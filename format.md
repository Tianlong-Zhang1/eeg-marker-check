# Event files · 事件文件

Compare **one continuous recording** at a time. Use a local copy of each log with no participant identifiers. Only time and event code are required in a table. An optional type column can separate stimulus, response or other events. Check that both streams represent the same events before comparing them.

每次核对一段连续记录。先复制并脱敏，表格只需保留时间和事件码，必要时再保留事件类型。核对两边的事件范围，例如只比较刺激标记。原始文件不会被改写。

## CSV and TSV · 逗号或制表符分隔的文本

The selected unit controls the calculation. If it disagrees with a recognized heading such as `time_ms` or `sample1`, review the `UNIT_CONFLICT` flag. `TYPES_NOT_FILTERED` and `MIXED_TYPES` remind you to compare like events. Equal codes can have different meanings across types.

核对按你选择的单位计算。如果与 `time_ms`、`sample1` 等可识别列名不符，结果会标出 `UNIT_CONFLICT`。看到 `TYPES_NOT_FILTERED` 或 `MIXED_TYPES` 时，请检查是否只比较了同类事件。同一码可能在不同类型中代表不同含义。

Example of a stimulus log in seconds, with a leading zero that matters.

刺激程序示例。时间单位为秒，事件码保留前导零。

```csv
onset,code
0.500,01
1.425,02
2.100,01
```

- Use UTF-8 with an optional BOM. Save comma-separated data as `.csv` and tab-separated data as `.tsv`. A header is required. Give every column a distinct, nonempty text name. Every record must have the same field count. Truly empty lines are ignored. Quoted fields, escaped double quotes and line breaks follow the conventions in [RFC 4180 §2](https://www.rfc-editor.org/rfc/rfc4180#section-2). The source row is the first physical line of the record, counting the header and blank lines.
- 使用 UTF-8 编码，首行放互不重复的文字表头。所有记录的列数须一致，空行会跳过。支持英文双引号包裹字段，字段中的双引号写作两个双引号。源行号从 1 计，包含表头和空行，多行字段取记录的起始行。
- Check the proposed columns and units. Ordinary [BIDS task events](https://bids-specification.readthedocs.io/en/stable/modality-agnostic-files/events.html) use `onset` in seconds and may contain negative onsets. This reader prefers `value` over `trial_type` when both are present. Verify the mapping against your codebook. A condition label may differ from a hardware trigger. Supply an explicit code column if the file has only onset and duration. This tool does not validate a BIDS dataset.
- 请核实时间列、码值列和单位。常规 BIDS 任务事件表的 `onset` 以秒为单位，可以为负。若同时有 `value` 和 `trial_type`，默认优先取 `value`。条件标签与硬件码可能不同，须对照编码表确认。只有起始时间和持续时间时应先补充事件码。此处不检查完整 BIDS 规范。
- Use decimal points. No thousands separators or appended units. For samples use integers and a positive sampling rate in Hz. An unspecified sample base requires confirmation. Check the acquired stream for cropping or a nonzero sample origin. A sample index alone does not identify that origin.
- 数值用小数点，勿附单位或千位分隔符。采样点应为整数，另填正采样率。若已裁剪或原始样本编号并不从 0 或 1 开始，先核准时间原点。多个文件分别重启计时的情况应拆开处理。

| Unit · 单位 | Seconds · 换算到秒 | First valid value · 最小值 |
| --- | --- | --- |
| Seconds · 秒 | `t` | Negative allowed · 可为负 |
| Milliseconds · 毫秒 | `t / 1000` | Negative allowed · 可为负 |
| Zero-based sample · 零基采样点 | `n / Hz` | 0 |
| One-based sample · 一基采样点 | `(n − 1) / Hz` | 1 |

## BrainVision VMRK · 采集端标记

Use a UTF-8 `.vmrk` containing a single `[Marker Infos]` section. The reader uses the marker type, description and **one-based** position. At 250 Hz, position 1 is 0 s and position 1000 is 3.996 s. Enter the rate for this recording. If your matching `.vhdr` gives `SamplingInterval` in microseconds, then `Hz = 1000000 / SamplingInterval`. A sampling interval of 4000 µs means 250 Hz. The tool does not open the header or read the EEG waveform. See the [BrainVision Core Data Format specification, §§3–5](https://www.brainproducts.com/download/specification-of-brainvision-core-data-format-1-0/) and [Brain Products’ marker example](https://pressrelease.brainproducts.com/markers/).

上传含一个 `[Marker Infos]` 区段的 UTF-8 文件。程序读取类型、描述和一基位置。采样率为 250 Hz 时，第 1 点为 0 秒，第 1000 点为 3.996 秒。请手动填写该次记录的采样率。如果对应的 `.vhdr` 内 `SamplingInterval` 以微秒计，采样率等于 1000000 除以该值。程序不会读取头文件或脑电波形。

The reader accepts the standard five marker fields and an optional empty or 20-digit date field. It decodes `\1` and byte 0x01 as commas in the type and description. Dates, file links, sizes and channels play no role in matching. One `New Segment` marker at sample 1 is excluded as metadata. The check stops on a second segment marker, on one starting elsewhere, or when a marker at a later sample has already appeared, even if it would be filtered out. Split at verified boundaries and reset both timelines per run. When available, `Stimulus` is preselected. Otherwise inspect the types and choose the desired records.

常规标记有五个字段，可附空白或 20 位日期字段。类型与描述中的 `\1` 和 0x01 表示逗号。日期、关联文件、时长和通道不参与配对。第 1 个采样点的单个 `New Segment` 只计入跳过数。若分段标记出现多次、位置不是第 1 点，或它之前已有位置大于 1 的标记，程序会停在对应行。即使先前的标记会被类型筛选排除也一样。请按确认过的边界分段，各段分别校准时间。含 `Stimulus` 时默认只选该类型。

## Code and order checks · 码值与顺序

Codes are case-sensitive text. Surrounding whitespace is trimmed. Optional normalization changes only an uppercase `S` followed by zero or more ordinary spaces and digits, such as `S  001` → `001`. In VMRK it applies only to `Stimulus`. The labels `R 1`, `s 1`, `01` and `1` remain distinct. Raw codes are retained. Review a merge warning before trusting a match. Codes that are empty, longer than 256 UTF-16 units, contain unsupported controls, or equal `n/a`, `NaN` or `null` ignoring case require correction. Filtering uses exact type labels after trimming. Selected times must be nondecreasing. Simultaneous events retain their file order and generate a warning.

码值按文字区分大小写，去除两端空白。可选规范化只会去掉纯数字前的大写 S 及其后的普通空格，例如 `S  001` 变为 `001`。在 VMRK 中仅处理 `Stimulus`。原码保留。若多种原码合并为同一码，应先复核编码含义。空码、超长码、含不支持的控制符或缺失值标记均需处理。按类型筛选时区分大小写。筛选后的时间须非递减，同一时刻的多条记录保留原序并提示。

## Reader limits · 解析范围

The input parser accepts at most 8,388,608 UTF-16 units and 100,000 data records per file. Tables are limited to 512 columns and 1,000,000 fields including headers, with up to 1,024 distinct labels in the detected type column. The matching engine may have a lower limit. Use the source directory and Node.js 20 to run `node --test tests/read.test.js`.

解析器每文件最多接收 8,388,608 个 UTF-16 码元和 10 万条数据记录。表格最多 512 列，含表头不超过 100 万个字段，自动识别的类型列最多 1,024 种标签。实际配对还受算法规模限制。
