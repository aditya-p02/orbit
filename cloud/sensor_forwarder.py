"""Forward one ESP32 serial stream to an authenticated ORBIT server."""
import argparse
import asyncio
import getpass
import json
import os
import re
from urllib.parse import urlsplit

import serial
from websockets.asyncio.client import connect


async def forward(port, node, url, token):
    endpoint = url.rstrip('/') + '/ws/sensor/' + node
    while True:
        try:
            with serial.Serial(port, 115200, timeout=0.25, exclusive=True if os.name == 'posix' else None) as device:
                async with connect(endpoint, additional_headers={'Authorization': 'Bearer ' + token}, max_size=4096) as socket:
                    device.reset_input_buffer()
                    await asyncio.to_thread(device.readline)
                    print(f'Node {node} connected. Forwarding frames.', flush=True)

                    async def send_frames():
                        count = 0
                        last_channel = None
                        buffer = b""
                        while True:
                            line = await asyncio.to_thread(device.readline)
                            buffer += line
                            if len(buffer) > 4096:
                                buffer = b''
                                continue
                            if buffer.endswith(b'\n'):
                                try:
                                    text = buffer.decode('utf-8').strip()
                                    frame = json.loads(text)
                                    if frame.get('node') != node:
                                        continue
                                    await socket.send(text)
                                    channel = frame.get('ch')
                                    if channel and channel != last_channel:
                                        print(f'Received Node {node} frame on channel {channel}', flush=True)
                                        last_channel = channel
                                except (UnicodeDecodeError, ValueError, AttributeError):
                                    continue
                                finally:
                                    buffer = b''
                                count += 1
                                if count % 100 == 0:
                                    print(f'Frames forwarded: {count}', flush=True)

                    async def receive_commands():
                        async for command in socket:
                            if node == 'B' and (command == 'HOME' or re.fullmatch(r'FOCUS (?:[1-9]|10|11) (?:[1-9][0-9]{2,3}|1[0-4][0-9]{3}|15000)', command)):
                                await asyncio.to_thread(device.write, (command + '\n').encode('ascii'))
                                print(f'Node B command: {command}', flush=True)

                    tasks = [asyncio.create_task(send_frames()), asyncio.create_task(receive_commands())]
                    try:
                        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                        for task in done:
                            task.result()
                    finally:
                        for task in tasks:
                            task.cancel()
                        await asyncio.gather(*tasks, return_exceptions=True)
        except Exception as exc:
            print(f'Connection or serial error: {exc}. Retrying in 3 seconds.', flush=True)
        await asyncio.sleep(3)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--node', choices=['A', 'B'], required=True)
    parser.add_argument('--port', required=True)
    parser.add_argument('--url', required=True, help='Render URL, starting with wss://')
    args = parser.parse_args()
    parsed = urlsplit(args.url)
    if parsed.scheme != 'wss' or not parsed.hostname or parsed.path not in ('', '/') or parsed.query or parsed.fragment or parsed.username:
        parser.error('URL must be a wss:// server origin')
    token = os.environ.get('ORBIT_SENSOR_TOKEN') or getpass.getpass('Sensor token: ')
    if not token or '\n' in token or '\r' in token:
        parser.error('A valid sensor token is required')
    asyncio.run(forward(args.port, args.node, args.url, token))


if __name__ == '__main__':
    main()
