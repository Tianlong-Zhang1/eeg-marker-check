# How to read the timing check · 如何理解事件核对结果

Use this check to shortlist events for manual inspection in a **single continuous run**. It compares event logs only. It cannot measure physical stimulus onset, EEG response latency, or the cause of a discrepancy.

适合在**同一段连续记录**中筛查值得回看的事件。这里比较的是两份日志。判断光、声刺激实际何时出现，需要光电二极管、麦克风等独立记录。仅靠两份日志无法分离时钟起点、链路延迟和刺激呈现延迟。

## Quantities · 计算口径

With A as the reference stream and B as the acquisition stream, timestamps are in seconds. For a paired event, the raw difference is `1000 × (B − A)` ms. The model subtracts an offset at the reported reference time and, when supported, a linear trend. The signed residual is

```text
residual_ms = 1000 × (B − A) − offset_ms − (A − reference_s) × drift_ppm / 1000
```

Positive residuals place the B event later than the model predicts. Negative residuals place it earlier. The magnitude of a residual controls the tolerance check. A constant delay common to every event can disappear into the estimated offset. A changing delay can also look like clock drift.

正残差表示采集端标记相对模型预测偏晚，负值表示偏早。容差比较的是残差绝对值。例如，100 秒内相对时间差增加 8 毫秒，对应 +80 ppm 的趋势。固定链路延迟会混入自动估计的偏移。缓慢变化的延迟也可能混入漂移。未给出漂移估计时，不应解读为漂移为零。

The tolerance is a review setting. Choose it from the protocol, timestamp precision and acquisition rate. For one-based sample indices, subtract one before dividing by the sampling frequency. At 250 Hz, adjacent samples are 4 ms apart.

复核容差应结合实验方案、时间戳精度和采样率设置。若采样点从 1 开始编号，转成秒时要先减 1，再除以采样率。以 250 Hz 为例，相邻采样点相隔 4 毫秒。

## Cases that require judgment · 人工复核

- **Periodic labels.** In a one-second train with one recurring code, an offset of 180 ms and an offset of 1180 ms can both explain the interior perfectly. The alternatives differ only at the boundaries. Use independently known synchronization pulses or a measured offset before deciding which events are absent.
- **重复码。** 若刺激每秒出现一次且码值相同，即使两个模型的残差都为零，仍可能整整错一拍。若相邻同码候选时间接近，请回到源行核对。不要用顺序或最小残差硬选。
- **Clock changes.** An interruption, reset, dropped block, or sample-rate mismatch can invalidate one affine fit. Check units and the recorded sample rate. Split at known breaks and inspect each segment separately.
- **时间基准。** 采样点转秒需先确认零基或一基和采样率。多个分段或重启应分开核对。不要跨越重置点套用同一条趋势线。
- **Interpretation.** An unmatched event means that the checker found no acceptable partner. A different event code, prior filtering, a large timing excursion, or a missing trigger can all cause this. In a rapid sequence, a missed event followed by an extra same-code marker can look like one out-of-tolerance pair. Check the neighboring rows. A run-level rating gives no probability for an individual pairing.
- **未匹配与超差。** 两侧独有记录可能来自漏触发、码值不一致、过滤规则或超出配对范围。快速重复刺激中，一次漏发和一次额外的同码触发也可能被列作一对超差事件。应核查原始行、相邻标记和事件类型。整体置信等级不能解释为某个配对正确的概率。

## Reproducible checks · 可重复核验

Run `node --test tests/science.test.js` in the source directory with Node.js 20. All cases use generated timestamps and event codes. The source indices used as ground truth are kept out of the inputs to the alignment routine.

测试以生成器预先记录的事件来源为真值，核对双方索引是否各出现一次、配对码值与先后顺序是否一致、时间差和残差是否能逐项复算。生成器不会把配对答案交给核对函数。

| Scenario | Expected behavior |
| --- | --- |
| 8 deterministic seeds × 2 slope signs, ±110 ppm, 1 kHz rounding, jitter and irregular repeated labels | Recover 2,800 pairs across 16 records, including 16 early and 16 late excursions. Identify 80 A-only and 48 B-only events. |
| 10,000 irregular events, four reused codes and +1,200 ppm as a synthetic stress case | Recover the 9,995 shared event identities despite cumulative drift exceeding 10 s. |
| 990 periodic cases in both input directions, cycle lengths 2–12, one to three interior losses | Hold the automatic result at low confidence when the correct cycle has no independent anchor. |
| Single-code trains, truncated ends, tied or identical candidates, too few distinct times | Withhold confident automatic assignments when the evidence is ambiguous. |
| Known manual reference, inclusive tolerance, search bounds | Respect the supplied model and avoid silently extending the offset search. |
| Sample-rate error of 2% or a 120 ms timing step | Leave visible discrepancies that call for manual review. |
| Embedded example with TSV times and one-based BrainVision positions | Recover 98 events within tolerance, one over threshold and one unmatched event on each side. Trace each anomaly to its original file row. |

The 16 seeded records recovered all 2,800 known pairs in the reference run. The largest observed absolute slope error was 1.307 ppm. All 990 cases in the short periodic matrix remained unresolved without an independent time anchor. These constructed cases test specific behavior. They do not estimate accuracy, sensitivity, or specificity on real experimental recordings.

在本次核验中，16 条固定种子的合成记录共还原 2,800 组已知配对，斜率最大绝对误差为 1.307 ppm。另将周期长度设为 2 至 12，每次从一侧中间删去 1 至 3 项，交换输入方向，共核对 990 种缺少独立同步参考的情形，均保留为低置信。以上结果不能用于推算真实实验的准确率、灵敏度或特异度。

## Technical references · 背景依据

The [MNE realign_raw documentation](https://mne.tools/stable/generated/mne.preprocessing.realign_raw.html) describes estimating offset and drift from shared events. [Lab Streaming Layer](https://labstreaminglayer.readthedocs.io/info/time_synchronization.html) explains the assumption of consistent drift for a linear clock mapping. [PsychoPy](https://psychopy.org/general/timing/) describes external validation of stimulus timing. These references provide timing context. They do not validate this matching implementation.
