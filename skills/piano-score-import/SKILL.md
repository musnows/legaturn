---
name: piano-score-import
description: 将用户提供的钢琴简谱、五线谱 PDF 或图像转为钢琴练习 App 可导入的 MusicXML 4.0，并核对双手、和弦、指法、换拍和跨小节延音。适用于制谱与校谱。
---

# 从谱面到练习文件

逐页读用户提供的原谱，按实际谱面识别。先定位标题、调号、拍号、小节编号、速度、手别、反复和图例。遇到位图、数字指法、附点、八度点或跨页延音时放大查看。仅转录所给材料。关键音符看不清时，给出页码、小节、声部和具体疑点，请用户核对。不要臆补缺页、指法或音乐内容。

## 交接格式

交付 UTF-8 文本 `.musicxml` 文件，根为 `<score-partwise version="4.0">`。写 work/work-title、可识别的作曲者、part-list 和一个钢琴 part（id 与 score-part 一致）。按演奏顺序写 measure，反复、跳房子等先按原谱展开，重新连续编号。App 会重排每行，忽略纸张坐标。禁止外部实体。

- 首小节 attributes 包含 divisions、key/fifths、time/beats 与 beat-type、staves=2 和两行编号 clef。换拍、转调、换谱号处重新写相应字段。divisions 是每四分音符的整数单位，选能整除最小时值的值。可用 direction/sound 的 tempo 表示每分钟四分音符数。
- 每只手至少一个 voice，右手用 1、3 等奇数，左手用 2、4 等偶数。staff 1 为上谱表，2 为下谱表，跨谱时手别仍看 voice。每个音及休止都写 voice、staff。不同声部用 backup 退回小节起点，必要时用 forward 定位。每个小节的时间游标从零开始。
- 音符依 MusicXML 顺序写 pitch（step、可选 alter、octave）、duration、可选 tie、voice、type、可选 dot 等、staff、notations。中央 C 为 C4，升降记号与调号均折算进实际 alter。休止用 rest 替代 pitch。和弦首音正常写，后续同起点音在 pitch 前写 `<chord/>`，这些音各有时值，但不推进游标。
- 简谱按 1 所指的实际音高和调号还原，结合上下点、手别和原谱图例确定八度。区分时值下划线、增时横线、附点、八度点和指法数字，0 为休止。长音按谱面时值写；跨小节同音延续要同时写 tie 和 notations/tied（start、stop，中间段先 stop 再 start）。连奏弧线 slur 不合并按键。保留附点、三连音的实际时值。
- 指法逐音写入 notations/technical/fingering，值 1–5。结合原图按音高匹配和弦指法，缺失则留空。例：`<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><technical><fingering>1</fingering></technical></notations></note>`（divisions=4）。

## 交付前核对

1. 重新解析成品，检查 XML 层次、声部时间线和小节编号。完整小节的期望长度为 divisions × 4 × beats ÷ beat-type。检查 backup 不会退到零以前，和弦按起点合并，弱起、尾小节按原谱处理。
2. 逐小节对比原谱，核对和弦音数、指法归属、休止、变音、左右手对齐。检查跨小节 tie 两端同音同手，换拍处和每页交界逐一复查。
3. 返回可下载的文件路径，报告小节数、换拍位置及仍需人工确认的地方。只交付曲谱数据，勿把针对本谱写的临时处理逻辑放进 Skill 或 App。
