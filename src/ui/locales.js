const interfaceMessages = new Map(`
检测到引擎配置被修改 · 查看差异|Review external configuration changes|外部設定の変更を確認
导入外部配置|Import external settings|外部設定を取り込む
保留启动器配置|Keep launcher settings|ランチャー設定を維持
暂不处理|Decide later|後で確認
选择目录|Choose directory|フォルダーを選択
应用 INT8 单会话|Apply INT8 for one session|INT8 単一セッションを適用
查看外部配置修改|Review external changes|外部の変更を確認
打开显存规划|Open GPU planner|VRAM 計画を開く
检查启动配置|Check launch settings|起動設定を確認
检查模型文件|Check model files|モデルファイルを確認
预填充|Prefill|プリフィル
读取耗时|Read time|読み取り時間
缓存命中|Cache hits|キャッシュヒット
思考内容 / 摘要|Reasoning / summary|推論 / 要約
页面导航|Navigation|ナビゲーション
工作台|Dashboard|ダッシュボード
AI 调参助手|AI tuning assistant|AI チューニング
优化目标|Optimization goal|最適化の目標
写入模型设置|Target model|対象モデル
更长上下文|Longer context|長いコンテキスト
单路速度|Single request speed|単一リクエストの速度
节省显存|Lower VRAM use|VRAM を節約
多路并发|Concurrency|同時実行
生成并验证|Generate and validate|生成して検証
继续优化|Refine proposal|調整を続ける
清空重置|Clear and reset|クリアしてリセット
方案预览|Preview|変更のプレビュー
回滚上次调参|Undo last tuning|前回の調整を元に戻す
应用并重启|Apply and restart|適用して再起動
验证通过|Validated|検証済み
需要调整|Needs revision|調整が必要
服务状态|Service status|サービス状態
模型库|Model library|モデルライブラリ
模型库为空|No models|モデルがありません
导入已有的 .basalt 文件，或从 Hugging Face 下载模型。|Import a .basalt file or download a model from Hugging Face.|.basalt ファイルを読み込むか、Hugging Face からモデルを取得してください。
导入本地模型|Import local model|ローカルモデルを読み込む
浏览 Hugging Face|Browse Hugging Face|Hugging Face を参照
文件丢失|File missing|ファイルがありません
已选用|Selected|選択済み
选用|Use model|モデルを使用
定位|Show file|ファイルの場所を表示
本地文件|Local file|ローカルファイル
引擎版本|Engine releases|エンジンのバージョン
引擎文档|Engine docs|エンジンドキュメント
选择测试模型|Choose test model|テストモデルを選択
等待模型列表…|Waiting for models…|モデル一覧を取得中…
模型测试|Model test|モデルテスト
新发现参数|New parameters|新しいパラメーター
重新扫描参数|Rescan parameters|パラメーターを再スキャン
预览最终启动命令|Preview launch command|起動コマンドをプレビュー
最终启动命令|Launch command|起動コマンド
复制命令|Copy command|コマンドをコピー
复制配置|Copy configuration|設定をコピー
启动配置|Launch configuration|起動設定
设置|Settings|設定
下载任务|Downloads|ダウンロード
版本与更新|Version and updates|バージョンと更新
服务停止|Service stopped|サービス停止
初始化环境|Preparing environment|環境を準備中
模型加载中|Loading model|モデルを読み込み中
服务运行中|Service running|サービス稼働中
正在停止|Stopping|停止中
启动或运行失败|Service error|サービスエラー
管理本机的 Basalt 推理服务。|Manage your local Basalt inference service.|ローカルの Basalt 推論サービスを管理します。
本地推理服务|Local inference service|ローカル推論サービス
安装 Basalt 引擎并添加模型，即可在本机启动。|Install the Basalt engine and add a model to start locally.|Basalt エンジンとモデルを追加して起動します。
一键启动|Start service|サービスを起動
启动服务|Start service|サービスを起動
停止服务|Stop service|サービスを停止
重启服务|Restart service|サービスを再起動
管理引擎|Manage engine|エンジンを管理
Basalt 引擎|Basalt engine|Basalt エンジン
Python 环境|Python environment|Python 環境
安装当前平台的发行包|Install a build for this platform|この環境向けのビルドをインストール
导入已有模型或从 Hugging Face 下载|Import a model or download one from Hugging Face|モデルを読み込むか、Hugging Face から取得します
管理|Manage|管理
安装|Install|インストール
安装更新|Install update|更新をインストール
有可用更新|Update available|更新があります
已是最新|Up to date|最新版です
可安装|Available|インストール可能
当前版本|Active version|現在のバージョン
启用|Activate|有効化
发行说明|Release notes|リリースノート
尚未安装 Basalt 引擎|No Basalt engine installed|Basalt エンジンが未インストールです
正在从 GitHub 获取发行版本…|Fetching releases from GitHub…|GitHub からリリースを取得中…
检查更新后可安装当前平台的发行包。|Check for updates to find a build for this platform.|更新を確認して、この環境向けのビルドを取得できます。
暂无发行版本|No releases available|利用できるリリースがありません
正在移除…|Removing…|削除中…
未安装|Not installed|未インストール
本地模型|Local models|ローカルモデル
尚未选择模型|No model selected|モデルが未選択です
显卡|GPU|GPU
正在检测|Detecting|検出中
未检测到|Not detected|検出されませんでした
显存占用|VRAM usage|VRAM 使用量
硬件检测|Hardware detection|ハードウェア検出
启动准备|Setup|起動の準備
设置引擎、模型与运行环境。|Set up the engine, model and environment.|エンジン、モデル、実行環境を設定します。
运行日志|Service log|実行ログ
Basalt 进程输出与加载状态|Basalt process output and load status|Basalt プロセスの出力と読み込み状態
复制日志|Copy log|ログをコピー
服务尚未启动。|The service is stopped.|サービスは停止しています。
用浏览器打开|Open in browser|ブラウザーで開く
刷新|Refresh|再読み込み
正在加载服务状态…|Loading service status…|サービス状態を読み込み中…
无法加载服务状态。请点击刷新。|Could not load service status. Refresh to try again.|サービス状態を取得できません。再読み込みしてください。
接口文档|API reference|API リファレンス
搜索方法、路径或接口名称|Search methods, paths or endpoints|メソッド、パス、エンドポイントを検索
接口分类|API categories|API の分類
没有匹配的接口。|No matching endpoints.|一致するエンドポイントがありません。
发送请求|Send request|リクエストを送信
恢复默认值|Restore defaults|既定値に戻す
请求参数|Request parameters|リクエストパラメーター
响应示例|Example response|レスポンス例
选择要运行的模型，或导入本地 .basalt 文件。|Choose a model or import a local .basalt file.|モデルを選ぶか、ローカルの .basalt ファイルを読み込みます。
模型目录|Model folder|モデルフォルダー
导入模型|Import model|モデルを読み込む
切换并重启|Switch and restart|切り替えて再起動
打开当前引擎目录|Open active engine folder|使用中のエンジンのフォルダーを開く
模型转换|Model conversion|モデル変換
下载转换脚本|Download converter|変換スクリプトをダウンロード
手动下载清单|Manual downloads|手動ダウンロード一覧
手动下载转换脚本|Download converter manually|変換スクリプトの手動ダウンロード
复制全部下载地址|Copy all URLs|すべてのURLをコピー
已下载 · 校验通过|Downloaded · Verified|ダウンロード済み・検証済み
引擎脚本可用|Engine script ready|エンジンスクリプトが利用可能
转换说明|Conversion guide|変換ガイド
必需|Required|必須
可选|Optional|任意
按清单中的相对路径将文件放入当前引擎目录，保留已有文件。返回模型库后会自动识别 tools/convert/convert.py。|Keep existing files and place downloads under the active engine directory using the listed paths. The library detects tools/convert/convert.py automatically.|既存ファイルを残し、一覧の相対パスに従ってエンジンフォルダーに配置してください。ライブラリで tools/convert/convert.py を自動認識します。
未下载|Not downloaded|未ダウンロード
未启用引擎|No active engine|エンジン未選択
缺少依赖|Missing dependencies|依存ファイルが不足
文件损坏或不完整|Damaged or incomplete|破損または不完全
导入原模型|Import source model|変換元を読み込む
转换为 Basalt|Convert to Basalt|Basalt に変換
基础模型与输入条件|Base model and requirements|ベースモデルと入力条件
配套权重|Additional weights|追加の重み
使用已识别的配套文件|Use detected files|検出したファイルを使用
手动选择 mmproj / DSpark|Choose mmproj / DSpark|mmproj / DSpark を選択
仅主模型（文本）|Text only|テキストのみ
输入文件|Input files|入力ファイル
开始转换|Start conversion|変換を開始
未转换|Unconverted|未変換
转换中|Converting|変換中
已转换 · 原模型|Converted · Source|変換済み・変換元
转换|Convert|変換
移除记录|Remove entry|登録を解除
删除原模型|Delete source|変換元を削除
查看原模型|View source|変換元を表示
仅下载|Download only|ダウンロードのみ
下载并转换|Download and convert|ダウンロードして変換
搜索仓库并下载可用于 Basalt 的模型文件。|Find and download model files for Basalt.|Basalt 用のモデルを検索、ダウンロードします。
访问令牌|Access token|アクセストークン
搜索模型或输入仓库名|Search models or enter a repository|モデルまたはリポジトリを検索
搜索模型或输入作者/仓库名|Search models or enter owner/repository|モデルを検索するか、所有者/リポジトリを入力
搜索模型|Search models|モデルを検索
下载|Download|ダウンロード
需要授权|Authorization required|認証が必要
查看文件|View files|ファイルを表示
返回搜索|Back to search|検索に戻る
没有找到仓库|No repositories found|リポジトリが見つかりません
试试其他模型名称，或输入完整的作者/仓库名。|Try another model name or enter owner/repository.|別のモデル名または所有者/リポジトリを入力してください。
正在读取 Hugging Face|Loading Hugging Face|Hugging Face を読み込み中
无法读取 Hugging Face|Could not load Hugging Face|Hugging Face を読み込めません
正在查找模型仓库…|Finding model repositories…|モデルリポジトリを検索中…
已加入模型库|In model library|ライブラリに追加済み
安装、更新或切换 Basalt 官方预编译发行包。|Install, update or switch official Basalt builds.|公式の Basalt ビルドをインストール、更新、切り替えできます。
手动加载|Load manually|手動で読み込む
Release 页面|Release page|リリースページ
检查更新|Check for updates|更新を確認
文档目录和搜索|Document tree and search|文書ツリーと検索
搜索文档|Search documents|文書を検索
搜索范围|Search scope|検索範囲
全部文档|All documents|すべての文書
当前文档|Current document|現在の文書
正则表达式|Regular expression|正規表現
搜索|Search|検索
翻译目录名称|Translate tree labels|ツリーの名前を翻訳
显示原名|Show original names|元の名前を表示
显示译名|Show translated names|翻訳した名前を表示
目标语言|Target language|翻訳先の言語
清空并显示所有语言选项|Clear and show all languages|入力を消去して全言語を表示
目标语言选项|Target language options|翻訳先の言語一覧
翻译文档|Translate document|文書を翻訳
解释选中段落|Explain selection|選択範囲を解説
模型加载后可翻译或解释|Load a model to translate or explain|モデルを読み込むと翻訳や解説が使えます
当前模型|Current model|現在のモデル
停止|Stop|停止
文档语言|Document language|文書の言語
原文|Original|原文
翻译|Translation|翻訳
文档内容|Document content|文書の内容
段落解释|Passage explanation|段落の解説
关闭|Close|閉じる
继续解释选中文字|Explain selected text further|選択した部分をさらに解説
请先选中要解释的正文。|Select a passage to explain.|解説する箇所を選択してください。
正在解释选中文字…|Explaining the selection…|選択範囲を解説中…
正在准备翻译…|Preparing translation…|翻訳を準備中…
正在翻译目录名称…|Translating tree labels…|ツリーの名前を翻訳中…
正在读取文档…|Reading document…|文書を読み込み中…
正在搜索…|Searching…|検索中…
未找到匹配内容。|No matches found.|一致する内容がありません。
请求已停止。|Request stopped.|リクエストを停止しました。
更改将在下次启动 Basalt 时应用。|Changes apply the next time Basalt starts.|変更は次回の Basalt 起動時に適用されます。
参数文档|Configuration reference|設定リファレンス
搜索参数名或释义|Search names or descriptions|名前や説明を検索
搜索启动参数|Search launch options|起動オプションを検索
仅显示已修改|Show configured options only|設定済みの項目のみ表示
编辑范围|Edit scope|編集範囲
全局|Global|グローバル
启动主模型|Primary model|起動するメインモデル
系统凭据存储|System credential store|システムの資格情報ストア
公共服务设置|Shared service settings|共有サービス設定
公共启动选项|Shared launch options|共有起動オプション
继承全局|Inherited from global settings|グローバル設定から継承
复制其他模型的值|Copy a value from another model|別のモデルから値をコピー
有未保存更改|Unsaved changes|未保存の変更
放弃更改|Discard changes|変更を破棄
保存配置|Save configuration|設定を保存
保存当前编辑并重启 Basalt|Save the current configuration and restart Basalt|設定を保存して Basalt を再起動
适用范围|Applies to|適用範囲
适用范围筛选|Filter by scope|適用範囲で絞り込む
全选|Select all|すべて選択
全不选|Deselect all|選択をすべて解除
参数分页|Configuration categories|設定の分類
启动参数|Launch options|起動オプション
正在加载参数目录…|Loading options…|オプションを読み込み中…
服务|Service|サービス
模型|Model|モデル
性能|Performance|パフォーマンス
未匹配分类|Unmatched categories|一致しない分類
模型与监听|Model and listener|モデルと待ち受け
访问与安全|Access and security|アクセスとセキュリティ
服务行为|Service behavior|サービスの動作
日志与统计|Logs and statistics|ログと統計
服务诊断|Service diagnostics|サービス診断
模拟服务|Mock service|模擬サービス
采样与思考|Sampling and reasoning|サンプリングと推論
扩展采样|Advanced sampling|詳細サンプリング
视觉与视频|Vision and video|画像と動画
控制向量|Control vectors|制御ベクトル
GPU 与自动调优|GPU and auto-tuning|GPU と自動調整
上下文与 KV|Context and KV|コンテキストと KV
专家缓存与内存|Expert cache and memory|エキスパートキャッシュとメモリ
提示词预填充|Prompt prefill|プロンプトの事前充填
草稿与推测解码|Draft and speculative decoding|ドラフトと投機的デコード
并发与会话缓存|Concurrency and session cache|並行処理とセッションキャッシュ
搜索结果|Search results|検索結果
全部已修改|All configured options|設定済みのオプション
高级 JSON|Advanced JSON|詳細 JSON
查看文档|View docs|ドキュメントを表示
未设置|Unset|未設定
默认|Default|既定値
当前值|Current value|現在の値
默认值|Default value|既定値
可选值或范围|Values or range|候補値または範囲
清除|Clear|消去
没有匹配的参数。|No matching options.|一致するオプションがありません。
在多轮会话中测试当前模型、工具调用和推理速度。|Test the current model, tool calls and inference speed in multi-turn sessions.|複数ターンで現在のモデル、ツール呼び出し、推論速度をテストします。
测试设置|Test settings|テスト設定
打开服务状态|Open service status|サービス状態を開く
会话|Session|セッション
测试会话|Test session|テストセッション
新会话|New session|新しいセッション
分支会话|Branched session|分岐セッション
删除会话|Delete session|セッションを削除
此会话和其中的消息将从本机删除。|This session and its messages will be deleted from this device.|このセッションとメッセージはこのデバイスから削除されます。
消息操作|Message actions|メッセージ操作
复制|Copy|コピー
重新生成|Regenerate|再生成
正在重新生成…|Regenerating…|再生成中…
删除|Delete|削除
删除消息|Delete message|メッセージを削除
删除后无法恢复。|Deletion is permanent.|削除は元に戻せません。
这条消息将从当前会话删除。|This message will be deleted from the current session.|このメッセージは現在のセッションから削除されます。
分支到新会话|Branch to new session|新しいセッションへ分岐
选择工作区|Choose workspace|ワークスペースを選択
移除工作区|Remove workspace|ワークスペースを解除
移除技能|Remove skill|スキルを解除
移除|Remove|取り除く
选择技能|Choose skill|スキルを選択
对话记录|Conversation history|会話履歴
你|You|あなた
会话与数据管理|Sessions and data|会話とデータ管理
保存新消息的轨迹和工具结果|Save traces and tool results for new messages|新しいメッセージのトレースとツール結果を保存
保存模型思考内容|Save model reasoning|モデルの思考内容を保存
轨迹保留时间|Trace retention|トレース保持期間
永久|Forever|無期限
7 天|7 days|7 日
30 天|30 days|30 日
90 天|90 days|90 日
保留期限在启动时检查。清理轨迹会保留聊天正文和思考内容。旧版备份需单独删除。|Retention is checked at startup. Clearing traces keeps chat and reasoning. Delete the old backup separately.|起動時に保持期限を確認します。トレースを削除しても会話と思考内容は残ります。旧版のバックアップは個別に削除してください。
打开数据目录|Open data folder|データフォルダーを開く
清理当前会话轨迹|Clear current traces|現在の会話のトレースを削除
清理全部轨迹|Clear all traces|全トレースを削除
删除全部会话|Delete all sessions|全会話を削除
删除旧版备份|Delete legacy backup|旧版バックアップを削除
已保存|Saved|保存しました
暂停队列|Pause queue|キューを一時停止
其他会话正在生成|Another session is generating|別の会話で生成中
上移|Move up|上に移動
编辑|Edit|編集
保存|Save|保存
编辑待发送消息|Edit queued message|送信待ちメッセージを編集
加载更早的消息|Load earlier messages|以前のメッセージを読み込む
查看请求 JSON|View request JSON|リクエスト JSON を表示
轨迹|Trace|トレース
用户消息|User message|ユーザーメッセージ
未执行的调用|Skipped call|未実行の呼び出し
工具调用|Tool call|ツール呼び出し
执行结果|Execution result|実行結果
上下文压缩|Context compression|コンテキスト圧縮
API 请求体（历史已移除）|API request body (history removed)|API リクエスト本文（履歴削除済み）
API 请求体|API request body|API リクエスト本文
思考内容|Reasoning|思考内容
仅返回工具调用|Tool calls only|ツール呼び出しのみ
仅返回思考内容|Reasoning only|思考内容のみ
返回了思考内容和工具调用|Reasoning and tool calls|思考内容とツール呼び出し
历史记录缺少响应内容|Response unavailable in history|履歴に応答内容がありません
流式响应（合并分片）|Streaming response (merged chunks)|ストリーム応答（結合済み）
历史响应（根据记录还原）|Historical response (reconstructed)|履歴から復元した応答
部分工具调用超限或格式异常，请查看调用记录。|Some calls exceeded limits or were malformed. Check the call details.|一部の呼び出しが制限超過または形式エラーです。
API 请求概览|API request overview|API リクエスト概要
请求已中断|Request interrupted|リクエスト中断
当前会话暂无轨迹|No trace for this session yet|この会話のトレースはありません
进行中…|In progress…|実行中…
模型回复|Model reply|モデルの応答
推理请求|Inference request|推論リクエスト
提示词|Prompt|プロンプト
输入要发送给模型的提示词|Enter a prompt for the model|モデルへのプロンプトを入力
输入消息，Enter 发送，Shift+Enter 换行|Enter to send, Shift+Enter for a new line|Enter で送信、Shift+Enter で改行
开始对话|Start a conversation|会話を始める
工具|Tools|ツール
显示条目|Showing entries|表示項目
下一页起点|Next page offset|次ページの開始位置
选择工作区后可使用本地工具。|Choose a workspace to use local tools.|ワークスペースを選ぶとローカルツールを使えます。
上下文|Context|コンテキスト
发送|Send|送信
加入队列|Queue|キューに追加
继续发送队列|Resume queue|送信を再開
请填写提示词或添加附件。|Enter a prompt or add an attachment.|プロンプトを入力するか、添付ファイルを追加してください。
附件|Attachments|添付ファイル
添加图片|Add image|画像を追加
添加视频|Add video|動画を追加
添加文件|Add file|ファイルを追加
图片和视频需要支持视觉的模型。请在启动配置中启用视觉模式，视频解码还需要 FFmpeg。|Images and videos require a vision model and vision mode. Video decoding also requires FFmpeg.|画像や動画には視覚対応モデルと視覚モードが必要です。動画のデコードには FFmpeg も必要です。
已添加的附件|Attached files|添付済みファイル
启动服务后显示当前模型支持的档位。|Start the service to see supported levels.|サービスを起動すると対応するレベルが表示されます。
正在确认当前模型支持的档位…|Checking supported reasoning levels…|対応する推論レベルを確認中…
当前模型的思考档位尚未确认。使用 Default。|Reasoning levels are unconfirmed. Using Default.|推論レベルは未確認です。Default を使います。
Medium 与 High 等效。|Medium and High are equivalent.|Medium と High は同じです。
High 与 Max 等效。|High and Max are equivalent.|High と Max は同じです。
Low、Medium 和 High 等效。|Low, Medium and High are equivalent.|Low、Medium、High は同じです。
Low = 50，Medium 和 High = 75，Max = 100。|Low = 50, Medium and High = 75, Max = 100.|Low = 50、Medium と High = 75、Max = 100。
XHigh 与 Max 等效。None 仍可能产生少量思考。|XHigh and Max are equivalent. None may still produce brief reasoning.|XHigh と Max は同じです。None でも短い推論が出る場合があります。
开始测试|Send|送信
取消请求|Cancel request|リクエストを取り消す
模型输出|Model response|モデル出力
等待测试|Ready to test|テスト待機中
复制回复|Copy response|応答をコピー
允许调用此工具？|Allow this tool call?|このツール呼び出しを許可しますか？
仅允许本次|Allow once|今回のみ許可
拒绝|Deny|拒否
推理过程|Reasoning|推論過程
运行测试后，回复会在这里实时显示。|Responses stream here after you send a prompt.|送信後に応答がここに表示されます。
服务尚未就绪。请在工作台启动 Basalt。|Start Basalt from the dashboard to begin testing.|ダッシュボードから Basalt を起動してください。
等待模型响应…|Waiting for the model…|モデルの応答を待機中…
正在准备附件，等待模型响应…|Preparing attachments and waiting for the model…|添付ファイルを準備し、モデルの応答を待機中…
正在生成…|Generating…|生成中…
测试完成|Test complete|テスト完了
请求已取消|Request canceled|リクエストを取り消しました
已达到服务端生成上限|Server generation limit reached|サーバーの生成上限に達しました
模型只返回了推理过程。|The model returned reasoning only.|モデルは推論過程のみを返しました。
没有模型回复。|No model response.|モデルの応答がありません。
已压缩早期对话|Earlier conversation summarized|過去の会話を要約しました
已使用最近的对话|Using recent conversation|直近の会話を使用しています
压缩失败，已使用最近的对话|Summary failed. Using recent conversation.|要約に失敗したため、直近の会話を使用しています
首 Token|First token|最初のトークン
思考耗时|Thinking time|思考時間
总耗时|Elapsed|経過時間
生成 Token|Output tokens|出力トークン
生成速度|Output speed|出力速度
模型测试正在等待工具授权|Model test is waiting for tool approval|モデルテストがツールの許可を待っています
管理存储位置、自动更新和运行环境。|Manage storage, updates and the runtime environment.|保存先、更新、実行環境を管理します。
运行环境文档|Runtime documentation|実行環境ドキュメント
界面语言|Interface language|表示言語
语言|Language|言語
模型测试设置|Model test settings|モデルテスト設定
工作区文件工具|Workspace file tools|ワークスペースのファイルツール
文件写入与重命名|Write and rename files|ファイルの書き込みと名前変更
预览创建、编辑和批量重命名操作后确认。|Review and confirm file creation, editing and batch renaming.|作成、編集、一括名前変更の内容を確認して実行します。
查看文件信息、搜索文本、计算 SHA-256 和查看 Git 记录。|Inspect files, search text, compute SHA-256 and view Git history.|ファイル情報、テキスト検索、SHA-256 の計算、Git 履歴に対応します。
网页搜索与读取|Web search and reading|ウェブ検索と閲覧
搜索公开网页并提取正文。发送关键词或访问链接前确认。|Search public pages and extract the main text. Approve each query or URL before it is sent.|公開ページを検索し、本文を抽出します。検索語の送信や URL の取得前に確認します。
自动调用本地只读工具和预设命令。联网和修改文件前确认。|Run local read-only tools and preset commands automatically. Confirm network requests and file changes.|ローカルの読み取り専用ツールと定義済みコマンドを自動実行します。ネット接続とファイル変更は確認が必要です。
列出目录并读取工作区中的文本文件。|List folders and read text files in the workspace.|ワークスペース内のフォルダーとテキストファイルを読み取ります。
预设只读命令|Preset read-only commands|読み取り専用の定義済みコマンド
检查 Git 版本和工作区状态。|Check the Git version and whether the folder is a Git worktree.|Git のバージョンと Git 作業ツリーかどうかを確認します。
网络搜索|Web search|ウェブ検索
搜索维基百科。发送关键词前单独确认。|Search Wikipedia. Each query requires approval before it is sent.|Wikipedia を検索します。検索語の送信前に確認します。
自动压缩上下文|Automatic context compression|コンテキストを自動圧縮
接近模型上下文上限时，由当前模型总结早期对话。|Let the model summarize earlier turns near its context limit.|上限に近づくと、モデルが過去の会話を要約します。
工具权限|Tool permissions|ツールの権限
白名单中的安全调用自动放行，其余逐次确认。|Safe allowlisted calls run automatically. Other calls require confirmation.|許可リスト内の安全な呼び出しは自動で実行し、それ以外は確認します。
自动放行白名单|Automatic approval allowlist|自動承認の許可リスト
工具按名称匹配，run_command 按预设子命令精确匹配。修改后保存测试设置。|Tools match by name, and run_command matches each preset exactly. Save test settings to apply changes.|ツールは名前で、run_command は個別の定義済みコマンドで照合します。変更後はテスト設定を保存してください。
预设子命令|Preset subcommands|定義済みサブコマンド
白名单条目|Allowlist entry|許可リストの項目
允许并加入白名单|Allow and add to allowlist|許可して許可リストに追加
此条目尚未加入白名单。|This entry is not on the allowlist.|この項目は許可リストに登録されていません。
命中白名单|Matched allowlist entry|許可リストに一致
此操作需要逐次确认。|This action requires confirmation each time.|この操作は毎回確認が必要です。
自动放行|Automatically approved|自動承認
手动确认|Manually approved|手動承認
已拒绝|Denied|拒否済み
重命名会改变已有文件的路径。|Renaming changes the paths of existing files.|名前変更は既存ファイルのパスを変更します。
搜索词可能包含凭据或敏感信息。|The query may contain credentials or sensitive information.|検索語に資格情報や機密情報が含まれている可能性があります。
自动读取限于公开 HTTPS 链接。|Automatic reading is limited to public HTTPS links.|自動で読み取れるのは公開 HTTPS リンクです。
链接可能包含凭据或签名参数。|The link may contain credentials or signature parameters.|リンクに資格情報や署名パラメーターが含まれている可能性があります。
修改模型或仓库指令需要确认。|Changing model or repository instructions requires confirmation.|モデルまたはリポジトリの指示を変更するには確認が必要です。
文件内容可能包含凭据。|The file contents may contain credentials.|ファイルの内容に資格情報が含まれている可能性があります。
此操作可能修改代码、配置或含脚本的页面。|This action may change code, configuration or a page with scripts.|この操作によりコード、設定、またはスクリプトを含むページが変更される可能性があります。
查看文件大小和修改时间，列出目录、读取和搜索文本。|View file size and modification time, list folders, read files and search text.|ファイルサイズと更新日時の確認、フォルダー一覧、テキストの読み取りと検索ができます。
创建文件、编辑文本和批量重命名，按权限模式处理。|Create files, edit text and batch rename according to the permission mode.|権限モードに従って、ファイルの作成、テキスト編集、一括名前変更を行います。
搜索公开网页并提取正文，按权限模式处理。|Search public web pages and extract their text according to the permission mode.|権限モードに従って、公開ページの検索と本文の抽出を行います。
工具调用上限|Tool call limits|ツール呼び出し上限
单次回复的调用数|Calls per model reply|モデル応答あたりの呼び出し数
整轮对话的工具往返次数|Tool rounds per turn|ターンあたりのツールラウンド数
整轮对话的工具调用数|Tool calls per turn|ターンあたりのツール呼び出し数
单个调用的参数上限（每单位 1024 字符）|Arguments per call (units of 1024 characters)|呼び出しごとの引数上限（1 単位 1024 文字）
部分工具调用已按设置的额度跳过。|Some tool calls were skipped because they exceeded the configured limits.|設定した上限を超えた一部のツール呼び出しをスキップしました。
本轮工具额度已用完，已执行的操作保留在工具记录中。|The tool limit for this turn was reached. Completed actions are in the tool log.|このターンのツール上限に達しました。完了済みの操作はツール履歴にあります。
当前权限模式没有提供可调用工具。|There are no tools available in the current permission mode.|現在の権限モードで使用できるツールはありません。
默认权限模式|Default permission mode|既定の権限モード
仅聊天|Chat only|チャットのみ
先询问|Ask first|実行前に確認
只读|Read only|読み取り専用
自动|Automatic|自動
使用对话和手动添加的附件。|Use the conversation and manually attached files.|会話と手動で添付したファイルを使用します。
每次调用工具前确认。|Ask before each tool call.|ツールを呼び出す前に毎回確認します。
自动列出目录和读取工作区文本。|List folders and read workspace text automatically.|ワークスペースのフォルダーとテキストを自動で読み取ります。
自动调用本地只读工具和预设命令。联网搜索仍需确认。|Run local read-only tools and preset commands automatically. Web searches still require approval.|ローカルの読み取り専用ツールと定義済みコマンドを自動実行します。ウェブ検索は確認が必要です。
每次询问|Ask every time|毎回確認
自动允许本地只读工具|Auto-approve local read-only tools|ローカルの読み取り専用ツールを自動許可
保存测试设置|Save test settings|テスト設定を保存
测试设置已保存|Test settings saved|テスト設定を保存しました
运行环境|Runtime environment|実行環境
Basalt 需要 NVIDIA Blackwell、CUDA 13 运行库及 Python 3.12 或更新版本。|Basalt requires NVIDIA Blackwell, CUDA 13 and Python 3.12 or newer.|Basalt には NVIDIA Blackwell、CUDA 13、Python 3.12 以降が必要です。
Python 路径|Python path|Python のパス
自动检测系统 Python|Detect Python automatically|Python を自動検出
选择|Choose|選択
恢复自动检测|Restore auto detection|自動検出に戻す
重新检测|Detect again|再検出
存储|Storage|ストレージ
模型下载目录|Model download folder|モデルのダウンロード先
选择目录|Choose folder|フォルダーを選択
应用数据目录|App data folder|アプリデータのフォルダー
引擎版本、应用设置和生成的启动配置。|Engine releases, app settings and generated launch configuration.|エンジン、アプリ設定、生成された起動設定を保存します。
打开目录|Open folder|フォルダーを開く
引擎更新|Engine updates|エンジンの更新
自动检查更新|Check for updates automatically|更新を自動確認
应用启动时检查一次，之后每小时检查。|Check at launch and once an hour afterward.|起動時と、その後 1 時間ごとに確認します。
自动安装新版|Install updates automatically|更新を自動インストール
服务空闲时下载最新版，并保留已安装的版本。|Download the latest release when idle and keep installed builds.|サービスが空いているときに最新版を取得し、既存の版を保持します。
保存设置|Save settings|設定を保存
设置已保存|Settings saved|設定を保存しました
代理设置|Proxy settings|プロキシ設定
用于 Hugging Face 搜索、模型下载，以及 GitHub Releases 的更新查询和发行包下载。|Used for Hugging Face, model downloads and GitHub Releases.|Hugging Face、モデル取得、GitHub Releases に使います。
连接方式|Connection mode|接続方法
跟随系统或环境变量|System or environment|システムまたは環境変数
直接连接|Direct|直接接続
手动设置|Manual|手動設定
代理地址|Proxy address|プロキシアドレス
不使用代理的地址|Proxy bypass|プロキシの除外先
支持 HTTP、HTTPS、SOCKS5。多个例外用逗号分隔。|Supports HTTP, HTTPS and SOCKS5. Separate exceptions with commas.|HTTP、HTTPS、SOCKS5 に対応します。除外先はコンマで区切ります。
保存代理|Save proxy|プロキシを保存
代理设置已保存|Proxy settings saved|プロキシ設定を保存しました
查看进度、暂停或继续下载。|View progress, pause or resume downloads.|進行状況を確認し、ダウンロードを一時停止・再開できます。
清空已结束任务|Clear finished downloads|完了したダウンロードを消去
准备下载|Preparing download|ダウンロードを準備中
下载中|Downloading|ダウンロード中
校验 SHA-256|Verifying SHA-256|SHA-256 を検証中
解包安装中|Extracting and installing|展開してインストール中
已完成|Completed|完了
已暂停|Paused|一時停止中
下载失败|Download failed|ダウンロード失敗
继续下载|Resume download|ダウンロードを再開
暂停|Pause|一時停止
重试|Retry|再試行
没有下载任务|No downloads|ダウンロードはありません
引擎和模型的下载进度会显示在这里。|Engine and model downloads appear here.|エンジンとモデルのダウンロードがここに表示されます。
当前速度|Current speed|現在の速度
已用时间|Elapsed time|経過時間
预计剩余|Time remaining|残り時間の見積もり
平均速度|Average speed|平均速度
已复制到剪贴板|Copied to clipboard|クリップボードにコピーしました
本次更新|Release notes|リリースノート
启动器设置|Launcher settings|ランチャー設定
启动行为|Startup behavior|起動時の動作
开机自动启动|Start at login|ログイン時に起動
登录 Windows 时打开 Basalt Launcher。|Open Basalt Launcher when you sign in to Windows.|Windows にログインすると Basalt Launcher を開きます。
开机自动启动仅在 Windows 便携版可用。|Start at login is available in the portable Windows app.|ログイン時の起動は Windows ポータブル版で利用できます。
打开应用后自动启动服务|Start the service when the app opens|アプリの起動時にサービスを開始
使用已保存的引擎、模型和启动配置。|Use the saved engine, model, and launch settings.|保存済みのエンジン、モデル、起動設定を使います。
项目仓库地址|Project repository URL|プロジェクトリポジトリの URL
用于顶部 GitHub 链接和启动器更新。留空使用项目默认地址。|Used by the GitHub shortcut and launcher updates. Leave blank to use the project default.|GitHub のショートカットとランチャーの更新に使用します。空欄にするとプロジェクトの既定値になります。
启动器 GitHub 项目|Launcher repository on GitHub|ランチャーの GitHub リポジトリ
关闭窗口时|When closing the window|ウィンドウを閉じるとき
询问|Ask each time|毎回確認
直接退出|Quit|終了
最小化到托盘|Minimize to tray|トレイに最小化
在线更新|Online update|オンライン更新
检查启动器更新|Check for launcher updates|ランチャーの更新を確認
打开发行页面|Open releases|リリースページを開く
下载更新|Download update|更新をダウンロード
更新包下载进度|Update download progress|更新ダウンロードの進捗
取消下载|Cancel download|ダウンロードをキャンセル
正在取消下载|Canceling download|ダウンロードをキャンセル中
正在查询 GitHub Releases…|Checking GitHub Releases…|GitHub Releases を確認しています…
项目暂未发布公开版本。|There are no public releases yet.|公開リリースはまだありません。
已是最新版本。|You are on the latest version.|最新バージョンです。
新版本没有当前架构的便携包。|The new release has no portable ZIP for this architecture.|新しいリリースにはこの環境向けのポータブル ZIP がありません。
发现新版本|New version available|新しいバージョンがあります
正在下载更新包…|Downloading the update…|更新をダウンロードしています…
正在校验 ZIP 和文件完整性…|Verifying the ZIP and its contents…|ZIP とファイルの整合性を確認しています…
已取消下载更新包。|Update download canceled.|更新のダウンロードをキャンセルしました。
请使用解压后的 Windows 便携版来安装更新。|Extract and run the portable Windows application to install updates.|Windows のポータブル版を展開して実行すると更新をインストールできます。
拖入 ZIP 更新包|Drop the update ZIP here|更新 ZIP をここにドロップ
也可以点击选择文件|Or click to choose a file|クリックしてファイルを選択することもできます
更新会停止当前服务并重启启动器。|Updating stops the service and restarts the launcher.|更新するとサービスが停止し、ランチャーが再起動します。
取消|Cancel|キャンセル
更新|Update|更新
手动加载引擎|Load an engine manually|エンジンを手動で読み込む
来源|Source|取得元
发行链接|Release URL|リリース URL
本地压缩包|Local archive|ローカルアーカイブ
已解压目录|Extracted folder|展開先フォルダー
链接|URL|URL
选择路径|Choose path|パスを選択
尚未选择路径|No path selected|パスが未選択です
版本|Version|バージョン
直接使用所选目录。首次启动可能会在该目录初始化 Python 环境。|Use the chosen folder directly. The first launch may initialize Python there.|選択したフォルダーを直接使います。初回起動時に Python 環境を準備することがあります。
SHA-256（可选）|SHA-256 (optional)|SHA-256（任意）
加载引擎|Load engine|エンジンを読み込む
Hugging Face 访问令牌|Hugging Face access token|Hugging Face アクセストークン
需要授权的仓库可能要求只读令牌。保存后由本机系统凭据存储保护。|Gated repositories may require a read-only token. It is stored in the system credential store.|制限付きリポジトリには読み取り専用トークンが必要な場合があります。OS の資格情報ストアに保存されます。
清除已保存的令牌|Clear saved token|保存済みトークンを消去
保存令牌|Save token|トークンを保存
`.trim().split('\n').map(line => {
  const [source, ...languages] = line.split('|');
  return [source, languages];
}));

const interfaceText = new WeakMap();
const interfaceAttributes = new WeakMap();
const translatedAttributes = ['title', 'aria-label', 'placeholder'];
const protectedText = 'script, style, pre, [data-no-translate], .doc-markdown, [lang=en]:not(html)';
let interfaceLocale = 'zh-CN';

function localizeInterfaceText(value) {
  const index = interfaceLocale === 'en' ? 0 : interfaceLocale === 'ja' ? 1 : -1;
  if (index < 0) return value;
  const key = value.trim();
  if (!key) return value;
  let translated = interfaceMessages.get(key)?.[index];
  if (!translated) {
    translated = key.split(' · ').map(part => {
      const [label, result] = /^(首 Token|总耗时|生成 Token|生成速度)( .+)$/.exec(part)?.slice(1) || [];
      if (label) return interfaceMessages.get(label)[index] + result;
      const hit = /^第 (\d+) 行$/.exec(part);
      if (hit) return index === 0 ? 'Line ' + hit[1] : hit[1] + ' 行目';
      const sessions = /^(\d+) 个会话$/.exec(part);
      if (sessions) return sessions[1] + (index === 0 ? ' sessions' : ' 件の会話');
      const storage = /^(文件|其中轨迹|旧版备份|请切换到) (.+)$/.exec(part);
      if (storage) {
        const labels = { 文件: ['Files', 'ファイル'], 其中轨迹: ['Traces', 'トレース'], 旧版备份: ['Legacy backup', '旧版バックアップ'], 请切换到: ['Switch to', '切り替え先'] };
        return labels[storage[1]][index] + ' ' + storage[2];
      }
      const count = /^(\d+) (个|项)$/.exec(part);
      if (count) return index === 0 ? count[1] + ' items' : count[1] + ' 件';
      const matches = /^(\d+) 份文档$|^(\d+) 处匹配$/.exec(part);
      if (matches) return matches[1] ? matches[1] + (index === 0 ? ' documents' : ' 件の文書')
        : matches[2] + (index === 0 ? ' matches' : ' 件一致');
      return interfaceMessages.get(part)?.[index] || part;
    }).join(' · ');
  }
  return value.replace(key, () => translated);
}

function translateInterface(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    if (!root.parentElement || root.parentElement.closest(protectedText) || root.parentElement.closest('textarea')) return;
    const saved = interfaceText.get(root);
    const source = saved && root.data === saved.rendered ? saved.source : root.data;
    const rendered = localizeInterfaceText(source);
    interfaceText.set(root, { source, rendered });
    if (root.data !== rendered) root.data = rendered;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest(protectedText)) return;
  const saved = interfaceAttributes.get(root) || {};
  for (const key of translatedAttributes) {
    const value = root.getAttribute(key);
    if (value === null) continue;
    const source = saved[key]?.rendered === value ? saved[key].source : value;
    const rendered = localizeInterfaceText(source);
    saved[key] = { source, rendered };
    if (rendered !== value) root.setAttribute(key, rendered);
  }
  interfaceAttributes.set(root, saved);
  for (const child of root.childNodes) translateInterface(child);
}

function setInterfaceLocale(locale) {
  interfaceLocale = locale || 'zh-CN';
  document.documentElement.lang = interfaceLocale;
  document.getElementById('settings-locale').value = interfaceLocale;
  translateInterface(document.body);
}

new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'childList') for (const added of record.addedNodes) translateInterface(added);
    else translateInterface(record.target);
  }
}).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: translatedAttributes });
