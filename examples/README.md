# Synthetic oddball marker check · 合成刺激标记核对

Both logs contain **100 stimulus events**. One recorded event is missing, one unexpected event replaces it in the total, and one paired marker arrives late. Counting the rows alone misses all three problems. The example checks marker alignment and timing logic. It contains no participants, EEG waveform or measured device latency.

两侧各有 **100 条刺激事件**。漏掉一条、额外出现一条，数量刚好相等。另有一条配对标记偏晚。仅检查总数会漏掉这三处问题。此例用于验证标记核对逻辑。全部时间和编码均为合成数据，不涉及被试、脑电波形或实测设备延迟。

## Import · 导入

| File / 文件 | Time / 时间 | Event code / 事件码 | Filter / 筛选 |
| --- | --- | --- | --- |
| A · `synthetic-oddball.tsv` | `onset` in seconds / 秒 | `value` | All / 全部 |
| B · `synthetic-oddball.vmrk` | One-based sample at 1000 Hz / 样本号从 1 起 | Description, strip the `S` prefix and padding / 去掉 S 前缀和空格 | `Stimulus` |

Use automatic alignment and a **10 ms** residual tolerance. Exclude the opening `New Segment` marker. The header's `.eeg` name is a placeholder. Only the two event files above are needed.

选择自动对齐，残差容限设为 **10 ms**。排除开头的 `New Segment`。文件头中的 `.eeg` 文件名仅为格式占位，核对只需上述两个文件。

## Expected result · 预期结果

98 in tolerance, 1 outside tolerance, 1 missing, 1 extra. All 101 result rows refer to independent events or pairs. File row numbers start at 1 and include header lines.

98 组在容限内、1 组超差、1 条疑似漏标、1 条额外标记，共 101 行核对结果。下表的源行号从 1 开始，包括文件头。

| Finding / 异常 | Code / 码 | A · row, time / 行号、时间 | B · row, time / 行号、时间 |
| --- | --- | --- | --- |
| Missing / 漏标 | 11 | 38 · 40.444 s | — |
| Extra / 多标 | 99 | — | 64 · 59.132 s |
| Late / 超差 | 12 | 69 · 73.133 s | 78 · 73.363 s |

A starts at 1.000 s. At A time zero the synthetic B clock is ahead by 180 ms. The gap grows by 80 μs per second (+80 ppm). Each B timestamp gets up to ±0.5 ms jitter before rounding to a 1 ms sample. The late event has **44 ms** of additional delay. Its raw B − A difference of **230 ms** includes the clock offset, drift and quantization. An estimator that reports offset at another reference time may show a different value.

A 首次刺激在 1.000 s。A 时钟零点处，B 的合成时间偏移为 +180 ms，此后每秒增加 80 μs（+80 ppm）。B 侧加入最多 ±0.5 ms 抖动，再按 1 ms 采样间隔取整。超差事件人为增加了 **44 ms**，两列原始时间相减所得 **230 ms** 还包括时钟偏移、漂移及量化影响。若工具在其他参考时刻报告偏移，数值会相应变化。

`truth.json` stores the injected conditions. Fields `a` and `b` are zero-based indices after filtering. Source file rows, trial numbers and sample positions start at 1.

`truth.json` 给出预设参数与异常位置。字段 `a`、`b` 是筛选后从 0 开始的事件索引。文件行号、刺激序号与样本位置从 1 开始。

## Optional verification · 可选复核

The offline demo needs no Python. To cross-check the marker file in a separate Python environment with MNE, run this from the examples folder. The supplied file was checked using MNE-Python 1.13.2.

网页演示无需 Python。也可在已安装 MNE 的独立 Python 环境中进入示例目录，运行下列代码检查标记时间。此示例已通过 MNE-Python 1.13.2 读取及逐条校对。

```python
from pathlib import Path

import mne

path = Path("synthetic-oddball.vmrk")
annotations = mne.read_annotations(path, sfreq=1000)
markers = [line.split("=")[1].split(",") for line in
           path.read_text(encoding="utf-8").splitlines() if "=Stimulus," in line]
assert len(annotations) == len(markers) == 100
for i, (_, code, sample, *_) in enumerate(markers):
    assert annotations.description[i] == "Stimulus/" + code
    assert abs(annotations.onset[i] * 1000 - (int(sample) - 1)) < 1e-8
```
