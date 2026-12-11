from scripts import node_b_forwarder


def test_reconnect_drops_buffered_and_first_partial_line(monkeypatch):
    sent = []

    class Serial:
        def __init__(self, *args, **kwargs):
            self.lines = [b"stale\n", b"partial\n", b'{"node":"B"}\n']

        def reset_input_buffer(self):
            self.lines.pop(0)

        def readline(self):
            if self.lines:
                return self.lines.pop(0)
            raise KeyboardInterrupt

        def close(self):
            pass

    class Socket:
        def connect(self, address):
            pass

        def sendall(self, line):
            sent.append(line)

        def close(self):
            pass

    monkeypatch.setattr(node_b_forwarder.serial, "Serial", Serial)
    monkeypatch.setattr(node_b_forwarder.socket, "socket", lambda *args: Socket())
    monkeypatch.setattr(node_b_forwarder.select, "select", lambda *args: ([], [], []))
    monkeypatch.setattr(node_b_forwarder.time, "sleep", lambda _: None)
    node_b_forwarder.run("COM3", "127.0.0.1", 9001, 115200)
    assert sent == [b'{"node":"B"}\n']


def test_focus_command_reaches_node_b_serial(monkeypatch):
    writes = []

    class Serial:
        def __init__(self, *args, **kwargs):
            self.lines = [b"partial\n", b'{"node":"B"}\n']

        def reset_input_buffer(self):
            pass

        def write(self, data):
            writes.append(data)

        def readline(self):
            if self.lines:
                return self.lines.pop(0)
            raise KeyboardInterrupt

        def close(self):
            pass

    class Socket:
        def connect(self, address):
            pass

        def recv(self, size):
            return b"FOCUS 11 10000\n"

        def sendall(self, line):
            pass

        def close(self):
            pass

    ready = iter([([True], [], []), ([], [], []), ([], [], [])])
    monkeypatch.setattr(node_b_forwarder.serial, "Serial", Serial)
    monkeypatch.setattr(node_b_forwarder.socket, "socket", lambda *args: Socket())
    monkeypatch.setattr(node_b_forwarder.select, "select", lambda *args: next(ready))
    monkeypatch.setattr(node_b_forwarder.time, "sleep", lambda _: None)
    node_b_forwarder.run("COM3", "127.0.0.1", 9001, 115200)
    assert writes == [b"FOCUS 11 10000\n"]
