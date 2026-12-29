# EEG Marker Check · 脑电事件核对

[中文在线试用](https://eeg-marker-check-lab.right-birch-2948.chatgpt.site/check?lang=zh) · [Try the demo in English](https://eeg-marker-check-lab.right-birch-2948.chatgpt.site/check?lang=en) · [定制服务与询价 / Format adapters](https://eeg-marker-check-lab.right-birch-2948.chatgpt.site/?lang=en#support) · [Offline downloads / 离线下载](https://github.com/Tianlong-Zhang1/eeg-marker-check/releases/latest)

**两份日志各有 100 条事件，为什么还有 3 处要查？** 演示里，刺激端第 38 行没有对应采集标记，采集端第 64 行多出一个码 99。另一组配对的原始时间差为 230 ms，扣除估计偏移和漂移后，仍晚了约 44 ms。工具会把这三条记录单独列出来，保留两端的文件行号。

**Both logs contain 100 events. Three records still need review.** In the synthetic example, one recorded marker is missing, an extra code 99 takes its place in the count, and another marker is about 44 ms later than the fitted time. Select any flagged point to inspect the original lines.

![Synthetic run with one unmatched event on each side and one timing outlier](preview.png)

## 试用

1. 下载并用现代浏览器打开 [index.html](https://github.com/Tianlong-Zhang1/eeg-marker-check/raw/refs/heads/main/index.html)。整个应用都在该文件里，可断网运行。打开后会自动核对合成示例，右上角可以切换中英文。
2. 点击“导入我的数据”，分别选择刺激程序日志 A 与采集端标记 B。支持有表头的 UTF-8 CSV、TSV 和 BrainVision VMRK。仅需事件记录，不需要上传脑电波形。
3. 核对时间列、单位、事件码和筛选条件。VMRK 的第一个样本编号为 1，须手动填写采样率。内置示例使用 1,000 Hz。每次仅核对一段连续记录，文件上限为每侧 8 MiB，筛选后上限为每侧 20,000 条事件。
4. 根据实验设计设置残差容差，点击“开始核对”。如两端时间基准已独立校准，可固定偏移，例如设为 0 ms。自动拟合会吸收整体固定延迟。
5. 选择图中事件定位原文件行号。需要追溯时可导出待复核或完整 CSV，或打印当前报告。打印版最多列出前 200 条待复核记录，完整结果以 CSV 为准。

首次尝试可直接使用[两份合成日志和预设真值](examples/README.md)。点击“清空数据”会清空当前应用中的记录。浏览器下载、打印文件和浏览器自身的历史记录需自行管理。

## Try it

1. Save [index.html](https://github.com/Tianlong-Zhang1/eeg-marker-check/raw/refs/heads/main/index.html) and open it in a modern browser. It contains the entire application and runs offline. Select **EN** or use `?lang=en` when serving it. The initial report uses generated data only.
2. Choose **Use my data**. Select a stimulus log (A) and recording markers (B) from a single continuous run. Use UTF-8 CSV or TSV with a header, or BrainVision VMRK. The limit is 8 MiB per file and 20,000 selected events per side.
3. Confirm time units, event codes and type filters. For VMRK, position 1 means time zero. Enter the actual sampling rate. The [synthetic example](examples/README.md) uses 1,000 Hz.
4. Set a tolerance based on the protocol. A fitted offset can absorb a constant physical delay. Where independently justified, set a fixed offset of 0 ms to compare on a common time base.
5. Inspect flagged points and their file lines. Export review rows or all rows as CSV. Printouts include at most the first 200 review rows. Select **Clear data** to discard the current in-memory logs.

## 阅读结果 · Interpreting results

| Status in CSV | Meaning | 应如何复核 |
| --- | --- | --- |
| `ok` | Paired within the chosen residual tolerance | 同码配对，残差未超限 |
| `late` | Absolute residual above tolerance, either sign | 正值偏晚，负值偏早。查看原差及附近事件 |
| `missing` | A only | 核查漏标、码值、筛选和时间范围 |
| `extra` | B only | 核查多标、码值、筛选和时间范围 |
| `ambiguous` | No reliable unique assignment | 用独立同步脉冲或已知偏移核对，勿强行配对 |

- **时间基准**。偏移在首个已选 A 事件处报告。原差为 B 减 A。残差为原差减去预期的相对时间差。空白漂移值表示没有采用漂移项。日志本身不能证明硬件延迟、刺激实际出现时刻或误差来源。
- **Matching.** A bounded, sampled search proposes offsets from shared codes and timing neighborhoods. Ordered one-to-one matching uses a wider association window than the residual tolerance. A robust fit only introduces drift when there are at least eight suitable pairs spanning 20 s and the trend improves the fit. The association window and evidence flags are in the export. Repeating codes, recording gaps and incorrect units require particular care.
- **数据保护**。下载的单文件可断网运行，日志只在浏览器内存中处理，不改写输入。在线试用需要访问托管平台。处理受限数据时，请遵循所在机构的数据管理要求，使用已审查的离线副本。报告会显示文件名，导出含事件码，分享前请脱敏。CSV 中可能被解析为公式或原本以英文单引号开头的事件码前会补一个英文单引号。按文本导入码值列可保留前导零。程序读取导出文件时，去掉带前缀的码值开头的一个英文单引号即可复原。
- **Privacy and scope.** The downloaded HTML runs without a network connection and keeps input logs in memory. The hosted demo requires a web request to the hosting provider. For restricted data, use a reviewed offline copy and follow your institution’s data rules. Reports display filenames and exports include codes. De-identify before sharing. CSV exports add one apostrophe to formula-like codes and to any code already starting with an apostrophe. Import code columns as text to keep leading zeros. When reading the raw CSV programmatically, strip one leading apostrophe from each prefixed code to recover its value. The checks concern research logs only and provide no clinical interpretation.

[文件规范与示例 · Formats](format.md) · [科学边界、验证和技术依据 · Methods and checks](science-review.md) · [合成真值 · Ground truth](examples/truth.json)

## Rebuild and test · 复现

Use Node.js 20 or later. Building the app and running the 57 unit and synthetic checks requires no packages or network connection.

```sh
node build.cjs
node --test tests/*.test.js
```

The optional end-to-end check requires Playwright and Chrome. With both installed, run `node tests/browser.cjs` to open the local file in an isolated offline browser. It writes its test artifacts to `browser-qa/`. The browser tests use synthetic data. They do not measure accuracy on participant recordings.

## Questions and adaptations · 适配需求

Format questions, reproducible bugs and requests for a custom batch adapter are welcome in [Issues](https://github.com/Tianlong-Zhang1/eeg-marker-check/issues/new/choose). Please describe your file type, time units and expected output. A few invented rows are enough. **All issues are public.** Keep recordings, participant information, contact details, access links and private project files out of the discussion.

可在 [项目问题区](https://github.com/Tianlong-Zhang1/eeg-marker-check/issues/new/choose) 提交格式问题、复现步骤或批处理适配需求。只需说明文件格式、时间单位、预期输出，需要时举几行虚构示例。**内容会公开**，请勿粘贴真实记录、参与者资料、联系方式、内部链接或未公开项目文件。工具可免费本地试用，定制开发另行商议。

This research utility and its synthetic fixtures were developed with AI assistance. It contains no participant data and is not a medical device.
