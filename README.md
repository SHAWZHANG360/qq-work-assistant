# QQ 工作助手 · DeepSeek 云端版

把重要通知私聊发给自己的 QQ 机器人，收到最多三项重点、时间和本条模型用量。支持文字、PNG/JPEG/WebP 图片，以及 PDF/DOCX/XLSX/PPTX/TXT/CSV 中能提取的正文。

**第一次搭建，请从 [完整安装教程](安装教程.md) 开始。** 教程包含 QQ 创建、DeepSeek 密钥、服务器购买、安装、本人绑定、SSH 管理页、测试和排错。无需先用 AI 生成代码，也无需安装 OpenClaw 或保持电脑上的 Codex 在线。

这是供个人使用的源码项目，包含安装脚本，不是腾讯或 DeepSeek 的官方客户端。普通私聊接入能力以你的 QQ 后台权限为准。当前版本支持 Ubuntu 24.04，x86_64/ARM64，建议至少 2GB 内存。请在一台**没有安装过本助手的服务器**上首次安装。

## 想让 Agent 帮你搭建

**只拿到链接的新用户，先看 [START_HERE.md](START_HERE.md)。** 已补上 Claude Code、TRAE、WorkBuddy 的项目入口、人工交接、网络失败和终端权限排错。想给朋友使用，看 [分享给好友](FRIEND_SHARING.md)。

把仓库链接交给 Codex、Claude Code、TRAE、WorkBuddy 或其他有终端权限的 Agent，并加一句：

> 请下载这个仓库，读取 START_HERE.md、AGENTS.md 和 AGENT_SETUP.md，检查我的环境后，实际帮我安装并验证。只有必须本人登录、购买、填写密钥、绑定和确认权限的步骤才交给我，并给出具体指引。只用我自己的账号，不要把密钥放进聊天或 GitHub。

仓库入口：[Agent 部署流程](AGENT_SETUP.md) · [Agent 约定](AGENTS.md) · [手动安装教程](安装教程.md)。提供链接本身不授予工具权限；Agent 需要能执行终端命令，并连接你授权的服务器。只有聊天能力的助手可以指导，但无法替你执行安装。

**v1.3.0 新增日历文件和管理员低余额提醒。** [下载 v1.3.0 源码包](https://github.com/SHAWZHANG360/qq-work-assistant/raw/refs/heads/main/qq-work-assistant-v1.3.0.zip) · [发布页](https://github.com/SHAWZHANG360/qq-work-assistant/releases/tag/v1.3.0) · [校验和](https://github.com/SHAWZHANG360/qq-work-assistant/blob/main/SHA256SUMS.txt) · [更新记录](CHANGELOG.md)

## 可选：家人或好友共用

仅本人使用无需额外操作。想共用现有机器人与服务器，可在配置向导选择开启，或安装/升级后运行 `sudo python3 /opt/qq-work-assistant/configure.py --sharing on`，再重启服务。管理员在 QQ 发 `/invite 称呼`，对方使用邀请后由管理员 `/approve 编号` 批准。费用仍由管理员支付，用量单独统计；成员无需另买服务器。逐步操作和关闭方法见 [FRIEND_SHARING.md](FRIEND_SHARING.md)。

## 回复和提醒规则

具体要做的事放在第一行，合并同一目标的重复步骤，保留本条 token 用量。不会再附上“还有几个待确认问题”“完整详情见服务器日志”；影响理解的图片模糊、附件未读全等情况保留一句提示。完整依据仍可在管理页查看。

| 收到的待办 | QQ 提醒 | 日历文件 |
| --- | --- | --- |
| 正文、截图或附件明确点名你，且能核对出你的未来日期和时刻 | 按你的那一项提醒 | 自动生成 `.ics` |
| 有待办，未点名你，或无法确定具体时刻 | 从收到通知算起 3 小时后提醒 | 可手动生成 |
| 已确认时间过去 | 标注“时间已过” | 不自动生成 |

先在配置向导填写用于核对名单的姓名。共享成员在自己的 QQ 私聊用 `/profile` 填写。三小时是查看待办的提醒时间，不会写进日历当作原通知的截止时间。定时任务每 30 秒检查一次，到期发送不调用模型。

**想把上一条通知存进手机日历？** 先发通知，等收到整理结果，再单独发 `/日历`。原文有未来时刻就按原文导出；要指定时间，发 `/日历 YYYY-MM-DD HH:mm`，替换为实际的未来日期和时刻。用 `/日历 行政` 标为黄色。打开收到的 `.ics`，核对时间，在日历应用点“保存”。手动导出不会额外调用模型或再建一条 QQ 提醒。[操作步骤和附件排错](安装教程.md#把一条通知存进手机日历)

**账户快没钱时谁会知道？** 管理员绑定后，助手用现有 DeepSeek 密钥约每 6 小时查询一次余额。人民币账户剩余 5 元或以下、美元账户剩余 1 美元或以下时，机器人私聊管理员；两种余额并存时，两者都到线才提醒。管理员可单独发 `/余额` 查看最近确认的状态和时间。查询不消耗模型 token。[使用与排错](安装教程.md#查看-deepseek-低余额提醒)

QQ 私聊发送 `提醒`（或 `/reminders`）查看，发送 `取消提醒`（或 `/cancel-reminders`）取消所有尚未发送的提醒。主动发送受 QQ 平台权限和额度限制，失败或结果不明会记录，不能保证无限推送，也不能替代重要事务的可靠闹钟。

2026-10-23 已补充一次真实 QQ 收件实测：明确时刻和收到后三小时的两条主动提醒均经手机确认，过期事项未新建提醒。详见 [验证记录](验证记录.md)；新部署仍须按 [三种时间规则验收](安装教程.md#三种时间规则怎样验收) 检查自己的账号。版本 ZIP 是发布时快照，后续验收说明以仓库最新文档为准。

## 名单核对：先判断有没有自己，再列待办

v1.2.1 起，发名单、抽检表或分工表时，助手先用**当前使用者自己配置的姓名**核对已提供的文字、图片识字和附件正文，并在回复顶部显示结果：找到本人、提供的名单中未找到，或材料不足以判断。普通通知不额外显示这一行，本条用量仍保留。

管理员在服务器运行 `sudo python3 /opt/qq-work-assistant/configure.py`，按提示保留已有密钥、填写姓名，再执行 `sudo systemctl restart qq-work-assistant`；家人或好友通过 QQ 发送下面的指令设置自己的姓名（将示例姓名替换为本人姓名）：

```text
/profile 示例姓名|-|-
```

指令中的两个 `-` 表示单位和部门留空；如果要保留这些关键词，请一并填入，例如 `/profile 示例姓名|示例单位|示例部门`。

没有配置姓名时，助手无法替你确定名单里有没有自己。姓名用于内容判断，不会替代 QQ 身份绑定；成员不会继承管理员的姓名。

找到本人后，应整理本人所在行和适用于全体的要求；未找到时，不再让你重复查看已提供名单，也不把仅限入选者的材料准备直接当作你的任务。全体人员仍须执行的要求会保留，准备、标注与提交同一材料尽量合并为一项。

“未找到”仅指这次提供的材料，不代表名单其他页面没有你。请提供完整、清晰的表格，包括表头和续页；模糊、裁切、同名或矛盾材料应补充核实。模型识字与理解仍可能出错，代码能检查姓名和引用是否有文本依据，但不能独立证明原图识字完全正确。

**升级已有通用版：** 下载 v1.3.0，解压到单独目录，在该目录执行 `sudo bash upgrade.sh`。不要重新执行首次安装脚本，也不要覆盖 /etc 或 /var/lib 下的数据。升级保留已有配置和历史；旧记录和已排提醒不会自动重算，新消息才按新规则处理。

**自己验收：** 用虚构名单分别测试：含你配置的姓名、不含该姓名、姓名模糊或表格不完整。检查顶部结论、待办是否适用，并确认全体要求没有被遗漏。共享模式下，各成员须用自己的姓名分别测试。不要用维护者的实测结果代替自己的手机验收。

## 已准备好账号和服务器的用户

下载仓库 ZIP，上传服务器，解压后进入能看到 `install.sh` 的目录，再运行：

```bash
sudo bash install.sh
sudo python3 /opt/qq-work-assistant/configure.py
sudo systemctl enable --now qq-work-assistant
sudo systemctl status qq-work-assistant --no-pager
```

向导会要求你填写自己的 AppID、QQ AppSecret、DeepSeek API Key，并选择是否开启家人/好友共享（默认关闭）。密钥不回显；姓名、单位和部门可以留空。不要把真实配置写进下载的源码文件，不要提交到 GitHub。

在自己电脑建立 SSH 隧道，打开管理页，复制临时绑定指令，发给自己创建的机器人，收到“本人绑定成功”后再发虚构测试通知。具体 SSH 命令和成功标志见教程。

## 数据和权限

- 默认只处理绑定者主动发送的私聊；可选择开启共享，让管理员与最多 3 位经邀请、批准的家人/好友使用，每人记录、提醒、关键词和用量隔离。不读取工作群或其他会话。身份绑定使用 QQ 事件中的用户标识，姓名关键词不能绕过授权。
- 文字、图片或文档提取文字会提交 DeepSeek，费用计入你自己的 API 账号；原文、附件和分析结果保存在你的服务器。
- 管理服务仅监听服务器的 `127.0.0.1:18080`，通过 SSH 隧道访问。不要改成公网监听，不要在云防火墙开放该端口。
- 密钥文件在 `/etc/qq-work-assistant/config.json`，权限 600、root 持有，由 systemd 凭据机制交给进程。**这不是磁盘加密**，服务器管理员仍可读取；请保护服务器账号和备份。
- 日历文件和定时提醒各自保存，手机上的日程由使用者选择导入。`/today` 从当天已完成的分析中选最多三项。
- QQ 转发卡片未必包含可读正文；文件没有传到机器人时，可通过管理页上传原文件。扫描 PDF、Office 内嵌图片不做自动 OCR，请改发清晰截图。

## 文件导航

| 文件 | 用途 |
|---|---|
| `START_HERE.md` / `FRIEND_SHARING.md` | 新用户与各 Agent 客户端起步 / 可选家人好友共享操作 |
| `AGENTS.md` / `AGENT_SETUP.md` / `CLAUDE.md` | Agent 入口、按阶段自动执行与人工操作指引 |
| `doctor.py` / `upgrade.sh` | 只读环境检查 / 备份后升级通用版 |
| `action-brief.mjs` / `reminders.mjs` | 动作优先的回复、持久化提醒与发送状态 |
| `安装教程.md` | 面向初学者的安装、使用和维护步骤，也可作为知乎图文正文 |
| `install.sh` | 安装 Node.js、Python 环境和 systemd 服务，不自动填写凭据 |
| `configure.py` / `config.example.json` | 交互配置向导 / 空字段说明模板 |
| `main.mjs` / `application.mjs` | 程序入口、本人授权、任务队列、分析和回复 |
| `qq-client.mjs` | 腾讯官方鉴权、WebSocket 私聊事件和回复 |
| `deepseek.mjs` / `deepseek-settings.mjs` | DeepSeek 请求、模型选择 |
| `attachments.mjs` / `documents.mjs` / `document-extract.py` | 图片下载验证、附件正文提取 |
| `personal-timing.mjs` / `calendar-commands.mjs` / `calendar-file.mjs` | 按姓名核对时间、处理日历指令和保存 ICS |
| `deepseek-balance.mjs` / `balance-monitor.mjs` | 查询官方余额、保存提醒状态并避免重复推送 |
| `store.mjs` / `usage-store.mjs` | 身份绑定、消息记录、用量统计 |
| `server.mjs` / `dashboard.html` | 通过 SSH 访问的管理页 |
| `*.test.mjs` / `test_configure.py` | 使用虚构数据的自动测试，不需要真实 API 密钥 |
| `PRIVACY.md` | 发布前检查范围、排除内容及后续分享注意事项 |

测试命令（在服务器安装后的目录运行；没有真实模型调用）：

```bash
cd /opt/qq-work-assistant
QQ_ASSISTANT_PYTHON=/opt/qq-work-assistant/.venv/bin/python ./node/bin/node --test *.test.mjs
python3 -B -m unittest test_configure.py test_doctor.py
```

运行凭据、私人日志和数据库均不在仓库内。仓库里的通知、用户标识和 `test-only` 密钥字样都是测试样例，不能用于实际登录。

已有通用版用户：从新下载的源码目录运行 `sudo bash upgrade.sh`。脚本保留配置、绑定和历史数据，先备份、测试再切换；不要先覆盖 `/opt/qq-work-assistant`，也不要删除数据重装。完整步骤见 [Agent 部署流程](AGENT_SETUP.md)。
