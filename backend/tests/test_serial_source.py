import sys
from types import SimpleNamespace

from orbit.ingestion.frame_source import SerialFrameSource


def test_serial_source_reads_bursts_and_discards_partial_and_oversized_lines(monkeypatch):
    chunks = iter([
        b'partial\n{"node":"A","n":1}\n{"node":"A",',
        b'"n":2}\n' + b'x' * 4096,
        b'x' * 20 + b'\n{"node":"A","n":3}\n',
    ])

    class FakeSerial:
        def __init__(self, *args, **kwargs):
            pass

        def read(self, size):
            return next(chunks)

        def close(self):
            pass

    monkeypatch.setitem(sys.modules, "serial", SimpleNamespace(Serial=FakeSerial))
    source = SerialFrameSource("A", "ignored")
    lines = source.lines()
    assert [next(lines) for _ in range(3)] == [
        '{"node":"A","n":1}',
        '{"node":"A","n":2}',
        '{"node":"A","n":3}',
    ]
    source.close()
