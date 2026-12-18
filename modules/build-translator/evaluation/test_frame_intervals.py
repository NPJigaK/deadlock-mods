"""Synthetic tests for the two simultaneous traces used in the Hideout check."""

from pathlib import Path
import tempfile
import unittest

from frame_intervals import compare


class FrameIntervals(unittest.TestCase):
    def setUp(self):
        self.work = tempfile.TemporaryDirectory()
        self.addCleanup(self.work.cleanup)
        self.a = Path(self.work.name) / "a.csv"
        self.b = Path(self.work.name) / "b.csv"

    @staticmethod
    def capture(path, times, chain="0x1"):
        header = "Application,ProcessID,PresentRuntime,SwapChainAddress,CPUStartQPCTime\n"
        path.write_text(header + "".join(f"deadlock.exe,42,DXGI,{chain},{t}\n" for t in times),
                        encoding="utf-8")

    def test_only_a_shared_gap_survives(self):
        self.capture(self.a, [10, 20, 60, 70, 110, 120])
        self.capture(self.b, [10, 20.01, 30, 40, 50, 60.01, 70, 110, 120])
        result = compare(self.a, self.b, 15, 100)
        self.assertEqual(result["first"]["over_33_33_ms"], 2)
        self.assertEqual(result["combined"]["over_33_33_ms"], 1)
        self.assertEqual(result["combined"]["intervals"], 6)
        self.assertEqual(result["combined"]["p50_ms"], 10)
        self.assertEqual(result["combined"]["p99_ms"], 40)

    def test_reject_unrelated_or_partial_data(self):
        self.capture(self.a, [10, 20, 30, 40])
        for times, chain in [([10, 20, 30, 40], "0x2"), ([20, 30, 40], "0x1"),
                             ([10, 20, 10, 40], "0x1"), ([10, 10.1, 20, 40], "0x1")]:
            with self.subTest(times=times, chain=chain):
                self.capture(self.b, times, chain)
                with self.assertRaises(ValueError):
                    compare(self.a, self.b, 10, 30)

    def test_select_one_launch_without_extending_coverage(self):
        for path in (self.a, self.b):
            self.capture(path, [10, 20, 30, 40])
        expected = compare(self.a, self.b, 10, 30)
        with self.b.open("a", encoding="utf-8") as handle:
            handle.write("deadlock.exe,43,DXGI,0x2,90\n")
        with self.assertRaises(ValueError):
            compare(self.a, self.b, 10, 30)
        self.assertEqual(compare(self.a, self.b, 10, 30, process_id=42), expected)
        for pid in (0, 43, 99):
            with self.subTest(pid=pid), self.assertRaises(ValueError):
                compare(self.a, self.b, 10, 30, process_id=pid)
        self.capture(self.a, [10, 20, 30, 40, 50])
        with self.assertRaisesRegex(ValueError, "cover"):
            compare(self.a, self.b, 10, 40, process_id=42)
        with self.b.open("a", encoding="utf-8") as handle:
            handle.write("deadlock.exe,42,DXGI,0x1,100\n")
        with self.assertRaisesRegex(ValueError, "contiguous"):
            compare(self.a, self.b, 10, 30, process_id=42)

    def test_selected_process_still_requires_one_swap_chain(self):
        for path in (self.a, self.b):
            self.capture(path, [10, 20, 30, 40])
        with self.b.open("a", encoding="utf-8") as handle:
            handle.write("deadlock.exe,42,DXGI,0x2,50\n")
        with self.assertRaisesRegex(ValueError, "swap chains"):
            compare(self.a, self.b, 10, 30, process_id=42)


if __name__ == "__main__":
    unittest.main()
