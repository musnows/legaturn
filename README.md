# Legaturn · 琴页

Legaturn（琴页）是一款为 Android 平板设计的横屏钢琴练习应用，也支持手机。导入 MusicXML 后，可以在简谱和五线谱之间切换。练习时，琴页通过设备麦克风识别琴声，标出弹奏位置，随进度更新谱面。

> **曲谱由用户自行提供，琴谱来源与本项目无关。** 公开版从空曲库开始。详见 [XML 琴谱来源与版权免责声明](#xml-琴谱来源与版权免责声明)。

## 开始练习

1. 从 [GitHub Releases](https://github.com/musnows/legaturn/releases/latest) 下载 APK，安装到 Android 8.0 或更高版本的设备上，横放在琴架上。也可以[从源码构建](#从源码构建)。
2. 打开「曲库」，选择「本地导入 XML」或「链接导入」，导入一份自己有权使用的钢琴谱。
3. 选择简谱或五线谱，再选择双手、左手或右手。分手练习时，另一只手的谱面会淡化。
4. 点击「开始练习」并允许使用麦克风。让设备能听到琴声，使用电钢琴时请开启外放。
5. 回练时左右滑动翻页，或拖动进度条定位，点选要从哪里开始的音符，再开始练习。

### 练习模式

| 模式 | 跟谱方式 |
| --- | --- |
| 连贯演奏（默认） | 标记错误，继续跟随演奏进度。 |
| 纠错练习 | 等待纠正。和弦漏音可以单独补弹，也可以重弹整个和弦。 |
| 无差别继续 | 识别到琴键后前进一步，弹错音也继续。同时弹下的和弦算一次。 |

点击谱面上方的模式名称即可切换。无差别继续模式会过滤缺少稳定音高的环境声，遇到休止或延音线连接的续音时无需额外按键。

「练习设置」里的「收音灵敏度」仅用于无差别继续模式。「标准」使用与其他模式相同的收音阈值。环境声导致误翻时选「低」，安静环境下轻弹容易漏检时选「高」。

可在练习设置中开启节奏提示，按当前演奏速度检查相对节奏。双手和弦、延音踏板及环境噪声都可能影响识别结果，错音提示仅供练习参考。

### 翻页与指法

默认每页 2 行、每行 4 小节，左右手合计为一行。可选择每页 1 至 5 行、每行 2、4 或 6 小节。

例如，开始时上行显示第 1 至 4 小节，下行显示第 5 至 8 小节。弹到第 5 小节时，下行留在原位，上行提前换成第 9 至 12 小节。单行模式按左右半屏交替更新。

点击「指法」可以显示或隐藏指法。简谱和五线谱共用指法标注，旧版本保存的指法仍可查看。

## 曲库与导入

点击左上角「曲库」打开「我的曲谱」。可按曲名搜索，当前曲目会高亮显示。使用右上角的关闭按钮或系统返回键可以收起曲库。

支持 UTF-8 编码的未压缩 MusicXML 钢琴谱，根元素为 `score-partwise`，包含一个钢琴 `part`。建议把右手写在奇数声部、左手写在偶数声部，并用 `staff` 标明谱表。单个文件上限为 16 MB。

| 入口 | 输入 |
| --- | --- |
| 本地导入 XML | 选择扩展名为 `.xml` 或 `.musicxml` 的 MusicXML 文件。 |
| 链接导入 → 单曲导入 | 粘贴可直接下载 MusicXML 文件的 HTTP 或 HTTPS 地址。 |
| 链接导入 → 批量导入 | 粘贴 JSON 清单的地址。清单顶层为字符串数组，每个元素是一首曲谱的完整下载地址。 |

批量清单示例，使用时请换成自己的地址。

```json
[
  "https://example.com/scores/scale.musicxml",
  "https://example.com/scores/chords.xml"
]
```

批量导入先去除清单中的重复链接，再按顺序下载。单项失败会继续处理后续曲谱，结束后列出新增、重复和失败数量及失败原因。

曲库按文件原始字节的 MD5 去重。相同文件换名或更换下载地址后再次导入，会复用已有记录和指法。MD5 不同的文件分别保存，同名曲目在列表中依次显示为「练习曲」「练习曲_1」「练习曲_2」。

### 从 PDF 或图片准备曲谱

仓库提供可选的 [piano-score-import Skill](skills/piano-score-import/SKILL.md)。把该目录安装到支持 Skill 的 Agent 后，可请它将你提供的简谱或五线谱整理为 MusicXML。导入前请对照原谱检查左右手、和弦、换拍、延音线和指法。运行琴页本身无需安装 Agent。

## 数据与权限

- **麦克风**用于在设备上实时分析音高和起音。琴页不保存或上传练习录音。
- **网络**用于获取用户指定的曲谱和 JSON 清单。批量导入时，设备会访问清单里的下载地址。
- **本地存储**保存曲谱、指法和练习设置。导入后的曲谱可离线使用，清除应用数据会移除本地曲库。

## 从源码构建

准备 JDK 17 或 21、Android SDK Platform 36 和 Android SDK Build-Tools 35.0.0。通过 `ANDROID_HOME` 或项目根目录下的 `local.properties` 配置 SDK 路径。仓库包含 Gradle Wrapper，首次构建需要联网下载依赖。

```sh
git clone https://github.com/musnows/legaturn.git
cd legaturn
./gradlew assembleDebug
```

Windows 使用 `gradlew.bat assembleDebug`。也可以用 Android Studio 打开项目根目录，等待 Gradle 同步后运行 `app`。

调试包位于 `app/build/outputs/apk/debug/app-debug.apk`。连接已开启 USB 调试的设备后，可执行以下命令安装。

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## XML 琴谱来源与版权免责声明

**用户导入、下载或通过 Agent 转换的 XML / MusicXML 琴谱，其来源与本项目无关。** 琴页提供曲谱读取、显示和练习功能。曲谱文件、单曲链接、批量清单及其指向的内容均由用户自行选择或由第三方提供。项目维护者不提供官方曲库，也不对第三方来源的授权状态、内容准确性或可用性作出保证。

音乐作品、编曲、制谱及相关素材的权利归各自权利人所有。**本项目的 MIT 许可仅适用于项目自身的软件及文档，不授予任何琴谱的使用或传播权利。** 文件格式转换、导入或指法编辑不会改变原有权利归属和许可条件。

请在获得授权或适用法律允许的范围内获取、转换、使用和分享琴谱。提交 Issue 或 Pull Request 时，请避免附上无权公开的曲谱、截图或下载链接。如发现本仓库中存在涉嫌侵权的内容，可通过 [GitHub Issues](https://github.com/musnows/legaturn/issues) 提供相关文件路径和权利说明，供维护者核查。

## 开源许可

琴页采用 [MIT License](LICENSE)。随项目分发的第三方组件按各自许可证使用。

- OpenSheetMusicDisplay 1.9.7 用于渲染五线谱。[BSD-3-Clause](app/src/main/assets/vendor/LICENSE) · [内含依赖声明](app/src/main/assets/vendor/opensheetmusicdisplay.min.js.LICENSE.txt)
- SparkMD5 3.0.2 用于曲谱文件去重。[WTFPL 2.0](app/src/main/assets/vendor/spark-md5.LICENSE)
- Gradle Wrapper 用于构建 Android 应用。[Apache-2.0](https://github.com/gradle/gradle/blob/v8.14.3/LICENSE)
