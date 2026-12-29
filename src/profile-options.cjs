const server = 'server';
const entry = 'entry';
const engine = 'engine';
const command = 'cli';
const anyInt = '整数';
const nonnegative = '≥ 0 的整数';
const rate = '0–1';
const off = 'Off';
const auto = 'Auto';
const none = '无';
const flash = 'Flash-Next / Qwen4-35B-A3B。';
const rope = 'Flash-Next / Qwen4-35B-A3B 和 Qwen3.8-27B。';
const sampled = '模型包的采样设置，否则由引擎决定';
const extraSampler = '模型包的采样设置，否则关闭';
const mainOnly = new Set((
  'gbnf-grammar more-samplers session-headers force-call-on-reopen tfs typical top-a xtc-threshold ' +
  'xtc-probability dynatemp-min dynatemp-max dynatemp-exponent smoothing-factor smoothing-curve totals-file totals-reset ' +
  'cost-in cost-out cost-cache-write cost-cache-hit mock-engine script tokenizer ple-io ple-row-cache ple-inflight drafter draft-vocab'
).split(' '));

function item(key, scope, type, defaultValue, range, description, rules = {}) {
  const where = ['gpu', 'gpu-mode', 'gpu-share'].includes(key) ? ['entry', 'basalt', 'basalt-bench', 'basalt-probe']
    : [{ model: 'model entry', cli: 'command line' }[scope] || scope];
  return { key, scope, type, defaultValue, range, description, where, ...rules, mainOnly: mainOnly.has(key) };
}
const text = (key, scope, value, range, description, rule) => item(key, scope, 'text', value, range, description, rule);
const path = (key, scope, value, range, description) => item(key, scope, 'path', value, range, description);
const list = (key, scope, value, range, description) => item(key, scope, 'list', value, range, description);
const flag = (key, scope, value, description) => item(key, scope, 'flag', value, 'On / Off', description);
const integer = (key, scope, value, range, description, min, max) => item(key, scope, 'integer', value, range, description, { min, max });
const number = (key, scope, value, range, description, min, max, exclusiveMin) =>
  item(key, scope, 'number', value, range, description, { min, max, exclusiveMin });
function choice(key, scope, value, choices, description, extra = {}) {
  const options = choices.split(' ');
  return item(key, scope, 'choice', value, options.join(' / '), description, { options, ...extra });
}

const groups = [
  ['binding', '模型与监听', 'server', [
    item('model', 'model', 'model', '无，须选模型', '模型库中的 .basalt 文件', '提供权重、分词器、聊天模板以及随包附带的视觉和草稿能力。'),
    item('alias', 'model', 'text', '由模型包决定', '字符串', 'API 对外公布的模型名称。多模型配置中的别名应唯一。'),
    text('host', server, '127.0.0.1', 'IPv4、IPv6 或主机名', '服务监听地址。0.0.0.0 或 :: 监听全部接口。非回环地址需要访问密钥。', { format: 'host' }),
    choice('log-colors',server,'auto','auto on off','服务控制台 ANSI 颜色，自动、开启或关闭。'),
    flag('terse',entry,off,'Qwen4 简洁回答。请求的 chat_template_kwargs.terse 优先。'),
    flag('late-edit-checkpoint',entry,off,'Mistral 5 Nano / Muse Glimmer 长文本尾部编辑检查点。限单槽、备用检查点且关闭内存和磁盘会话缓存，另有模型专属限制。'),
    flag('pool-spread',server,off,'请求池中无会话 ID 时优先按负载分配，再匹配提示词前缀。'),
    integer('listen-fd',server,none,'Linux 专用，已打开的监听文件描述符','仅适用于外部进程传入监听套接字的场景，桌面启动不支持。',0),
    text('web-host', server, '127.0.0.1', 'IPv4、IPv6 或主机名', '独立控制台监听地址，需同时设置 web-port。', { format: 'host' }),
    integer('web-port', server, none, '1–65535，不能与 port 相同', '独立控制台端口。留空时控制台与 API 共用端口。', 1, 65535),
    integer('max-loaded-models', server, '1', '≥ 1', '可同时驻留的模型数。各模型需要互不重叠的 GPU。', 1),
    integer('max-queue', server, off, '≥ 0', '引擎等待队列的上限，超出时返回 429。', 0),
    number('queue-timeout', server, off, '正数，秒', '引擎排队超时后返回 503。', 0, undefined, true),
    choice('health-loading', server, '200', '200 503', '模型加载、切换或唤醒期间 /health 返回的 HTTP 状态码。选择 503 可让反向代理等待服务就绪。'),
    integer('port', server, '8080', '1–65535', '服务使用的 TCP 端口。', 1, 65535),
    item('config', command, 'config', 'Basalt 无默认文件；启动器会生成配置', '现有 v2 JSON 文件', '可把现有配置导入编辑器。启动时使用应用生成的配置副本，原文件保留。'),
    path('python', command, '启动器准备的发行包 .venv', '已安装发行包依赖的 Python 3.12+ 可执行文件', '用 --python 直接指定服务解释器。留空时自动使用发行包的虚拟环境。')
  ]],
  ['access', '访问与安全', 'server', [
    item('api-key', command, 'secret', none, '单行访问密钥', '给 /v1/ API 加上 Bearer 或 x-api-key 验证。与 api-key-file 互斥。'),
    path('api-key-file', command, none, '文本文件路径', '从文件第一行读取访问密钥。与 api-key 互斥。'),
    list('allowed-host', server, none, '每行一个主机名；* 表示任意主机名', '补充服务接受的 HTTP Host 白名单。'),
    list('cors-origin', server, none, '每行一个来源，例如 https://example.com', '允许指定网页来源跨域调用 /v1/ API。')
  ]],
  ['service', '服务行为', 'server', [
    flag('fit-max-tokens', entry, off, '生成预算超过剩余上下文时自动缩减预算，避免直接返回 400。'),
    flag('open', server, off, '服务就绪后自动打开 Basalt 网页。'),
    flag('lazy', server, off, '收到首个请求时才加载模型。按需模式会取消独立视觉进程。'),
    integer('idle-unload', entry, off, '空闲秒数，≥ 0；0 关闭', '达到空闲时间后卸载模型并释放显存。', 0),
    integer('idle-sleep', entry, off, '空闲秒数，≥ 0；0 关闭', '空闲后释放显存并保留 RAM 副本，以便较快恢复。仅 Linux。', 0),
    integer('model-cache-mib', server, off, 'MiB，≥ 0；0 关闭', '多模型路由切换时，在 RAM 中暂存模型；超过预算时优先淘汰最久未用的模型。仅支持 Linux 多模型。', 0),
    integer('min-free-vram-mib', entry, off, 'MiB，≥ 0', '加载模型所需的最少可用显存。显存不足时返回 503。', 0),
    flag('grammar', entry, 'On', '由引擎约束工具调用和 JSON 输出，使其符合声明的结构。'),
    integer('max-payload-mib', server, '256 MiB', 'MiB，正整数', '允许的最大 HTTP 请求体大小。超出时返回 413。', 1),
    choice('gbnf-grammar', server, off, 'on off', '允许客户端提交自定义 GBNF 或 grammar_schema 约束。'),
    choice('more-samplers', server, off, 'on off', '允许使用扩展采样器。使用时通常还须把 top-k 设在 1–64。'),
    text('session-headers', server, none, '以逗号分隔的 HTTP 请求头名', '优先从这些请求头读取会话 ID，以便找到对应的缓存槽。'),
    flag('force-call-on-reopen', server, off, '在提供工具且模型未输出内容或调用就重开思考块时，结束思考并要求调用工具。'),
    integer('stall-seconds', engine, '60 秒', '≥ 0 秒；0 关闭', '请求长时间没有生成 token、预填充进度或校验窗口时重启卡住的引擎。', 0)
  ]],
  ['logging', '日志与统计', 'server', [
    flag('debug', server, off, '在日志中记录每个请求和模型的原始输出。'),
    flag('request-lines', server, off, '将每个请求的摘要写入进程输出。'),
    path('totals-file', server, '配置文件旁的 .totals.json；多模型分别保存', '文件路径、none 或 off', '跨重启保留请求数和 Token 数。多模型默认按模型名生成分别的统计文件。'),
    flag('totals-reset', command, off, '启动时把旧统计文件移到 .prev.json，并开始新统计。'),
    number('cost-in', server, '0', '≥ 0 美元 / 百万 Token', '输入 Token 单价，用于计算统计成本。', 0),
    number('cost-out', server, '0', '≥ 0 美元 / 百万 Token', '输出 Token 单价，用于计算统计成本。', 0),
    number('cost-cache-write', server, '继承 cost-in', '≥ 0 美元 / 百万 Token', '新写入缓存的输入 Token 单价。', 0),
    number('cost-cache-hit', server, '继承 cost-in', '≥ 0 美元 / 百万 Token', '缓存命中的输入 Token 单价。', 0)
  ]],
  ['sampling', '采样与思考', 'server', [
    number('thinking-temperature', server, sampled, '≥ 0', '仅调整思考阶段的采样温度，结束思考后恢复普通 temperature。请求可单独覆盖。', 0),
    choice('reasoning-wrap-up',entry,'model','model bare','达到思考预算后，model 尝试添加模型收尾语句，bare 只添加结束标记。'),
    choice('script-filter', engine, off, 'off auto ban-cjk', '抑制回答中意外混入的文字系统。auto 根据提示词自动抑制，ban-cjk 强制禁止中日韩文字，中文对话请勿启用。'),
    number('temperature', entry, sampled, '≥ 0；0 = 贪心', '缩放采样分布，较大的值增加随机性。', 0),
    number('top-p', entry, sampled, '0 < p ≤ 1；1 关闭', '保留累计概率刚达到 p 的候选 Token。', 0, 1, true),
    integer('top-k', entry, sampled, '≥ 0 的整数；0 或 -1 关闭', '只保留概率最高的 K 个 Token。', -1),
    number('min-p', entry, sampled, rate, '按最高候选概率的指定比例过滤低概率 Token。', 0, 1),
    number('presence-penalty', entry, sampled, '数值；0 关闭', '按 Token 是否已出现施加固定惩罚。'),
    number('frequency-penalty', entry, sampled, '数值；0 关闭', '按 Token 已出现的次数施加惩罚。'),
    number('repetition-penalty', entry, sampled, '> 0；1 关闭', '按比例惩罚窗口中已出现的 Token。', 0, undefined, true),
    integer('penalty-last-n', entry, '模型包优先；否则 64', '0–4096', '计算重复与频率惩罚时回看的 Token 数。', 0, 4096),
    integer('seed', entry, sampled, anyInt, '固定采样的随机种子。'),
    choice('reasoning-effort', entry, '模型聊天模板默认', 'none low medium high xhigh max', '请求未指定思考模式或预算时使用的强度。具体模型支持的值见「模型测试」。'),
    integer('reasoning-budget-tokens', entry, '0', nonnegative, '未在请求中指定预算时，允许生成的思考 Token 数。', 0),
    integer('thinking-max-codeblocks', entry, '0（关闭）', nonnegative, '思考阶段完成指定数量的围栏代码块后切换到正式回答，避免反复改写代码。', 0),
    integer('thinking-loop-tokens', entry, '256', '≥ 0；0 关闭', '同一 Token 在思考中重复到该次数时结束思考。', 0),
    item('answer-room', entry, 'mixed', auto, 'auto 或 ≥ 0 的整数；0 关闭', '为结束思考和生成最终回答预留输出空间。', { options: ['auto'], min: 0, whole: true })
  ]],
  ['samplers', '扩展采样', 'server', [
    number('tfs', server, extraSampler, rate, 'Tail-free 采样阈值。0 或 1 关闭。', 0, 1),
    number('typical', server, extraSampler, rate, '局部典型采样阈值。0 或 1 关闭。', 0, 1),
    number('top-a', server, extraSampler, rate, '按最高候选概率的平方设置保留阈值。0 关闭。', 0, 1),
    number('xtc-threshold', server, extraSampler, '0–0.5', 'XTC 剔除高概率候选前使用的门槛。', 0, 0.5),
    number('xtc-probability', server, extraSampler, rate, 'XTC 在每个解码步触发剔除操作的概率。', 0, 1),
    number('dynatemp-min', server, extraSampler, '≥ 0', '按概率分布的熵调整温度时使用的下限。', 0),
    number('dynatemp-max', server, extraSampler, '≥ 0', '动态温度的上限。上下限相同时关闭。', 0),
    number('dynatemp-exponent', server, extraSampler, '≥ 0', '控制熵变化与动态温度之间的曲线。', 0),
    number('smoothing-factor', server, extraSampler, '≥ 0；0 关闭', 'KoboldCpp 兼容的 logit 平滑强度。', 0),
    number('smoothing-curve', server, '模型包优先；1 表示线性与三次形式', '数值', '调整 logit 平滑曲线的形状。')
  ]],
  ['gpu', 'GPU 与自动调优', 'model-and-gpus', [
    text('gpu', entry, '0', '0、0,1 或 all', '选择 GPU 编号。列表中的第一张是主卡。', { format: 'gpu', options: ['all'] }),
    choice('gpu-mode', entry, none, 'peer split tensor pool', '选择多卡协作方式。选定多张卡时需要指定模式。'),
    text('gpu-share', entry, '由多卡模式决定', '逗号分隔的正数，例如 3,1', '按 GPU 顺序设置相对负载权重。', { format: 'shares' }),
    integer('peer-reserve-mib', engine, '600 MiB', 'MiB，非负整数', '给副卡预留的显存，用于专家数据以外的缓冲区。', 0),
    flag('peer-exclusive', engine, 'Auto，依副卡与空闲 RAM 决定', flash + '副卡承担的专家可从主机驻留预算中扣除。'),
    text('pool-affinity', engine, 'auto', '亲和性模式，由引擎版本验证', '选择用于计算专家工作线程数的 CPU 核心类别。'),
    integer('pool-workers', engine, '物理核数减 1；混合 CPU 按 P 核和半数 E 核计算', nonnegative, '显式设置 CPU 专家池工作线程数。', 0)
  ]],
  ['context', '上下文与 KV', 'context-and-kv-cache', [
    integer('max-context', engine, '8192 Token', '正整数；上限由模型决定', '每个槽可使用的最大上下文长度。KV 显存随长度增加。', 1),
    choice('kv', engine, '多数模型 fp16；DeepSeek / ERNIE 默认 fp8',
      'fp16 fp8 int8 nvfp4 q4_0 k8v4 k8v5',
      'KV 缓存格式。Flash-Next / Qwen4：fp16、int8、nvfp4、q4_0、k8v4、k8v5。Qwen 27B / 35B：fp16、int8、nvfp4、k8v5。DeepSeek / Hy4 / ERNIE：fp8、fp16。Inkling 另支持 int8 与 nvfp4。k8v5 为实验性格式。'),
    path('kv-disk',engine,off,'本地可写目录','Qwen4-35B-A3B / Qwen3.8-Flash-Next 的流式 INT8 KV 磁盘缓存。需要 kv-resident ≥ 20480，单活动会话。'),
    flag('no-prompt-split',engine,off,'Qwen4-35B-A3B 的 peer 模式下只在主卡预填充，副卡仍参与专家计算。'),
    choice('diag-tensor-link',engine,auto,'host p2p','仅用于双卡 tensor 通信诊断。host 经锁页内存，p2p 要求 CUDA 支持对等访问。'),
    integer('kv-resident', engine, '0', '0 或正整数；Flash-Next 非零时至少 20480', rope + '指定保留在显存中的 KV 单元，其余放入锁页内存。', 0),
    choice('rope-scaling', engine, '由模型决定；否则 none', 'none linear yarn', rope + '选择扩展上下文时的 RoPE 缩放方式。'),
    number('rope-scale', engine, '由模型决定；否则 1', '数值', rope + '线性或 YaRN 的缩放倍数。'),
    number('rope-freq-base', engine, '0（由模型决定）', '数值；0 自动', '覆盖 RoPE 的频率基数。'),
    number('rope-freq-scale', engine, '0（由模型决定）', '数值；0 自动', '覆盖 RoPE 的频率缩放。'),
    integer('yarn-orig-ctx', engine, '0（使用模型原始上下文，文档示例 262144）', nonnegative, 'YaRN 计算所用的原训练上下文。', 0),
    number('yarn-ext-factor', engine, auto, '数值', '控制 YaRN 的外推插值比例。'),
    number('yarn-attn-factor', engine, '1', '数值', '应用于 YaRN 注意力的缩放系数。'),
    number('yarn-beta-fast', engine, '32', '数值', 'YaRN 的高频过渡阈值。'),
    number('yarn-beta-slow', engine, '1', '数值', 'YaRN 的低频过渡阈值。')
  ]],
  ['memory', '专家缓存与内存', 'expert-cache-and-memory', [
    integer('vram-reserve-mib', engine, '700 MiB；部分 Flash-Next 为 300；Inkling 2 Mini 留 1 GiB',
      'Windows ≥ 256 MiB；Linux ≥ 128 MiB', '主卡为计算图、工作区和输出头保留的显存。引擎可按内核需求提高下限。', 128),
    flag('resident-experts', engine, '有专家配置时启用', flash + '把放不进显存的专家锁定于系统内存；RAM 不足时使用文件映射。'),
    number('resident-budget-gib', engine, auto, '≥ 0 GiB', flash + '按热度选择驻留在系统内存的专家。文档的自动 resident 指此预算。', 0),
    flag('mmap-experts', engine, off, flash + '采用文件映射加载专家。首次轮次可能出现缺页。'),
    path('shared-expert-arena', engine, off, '共享文件路径，例如 /dev/shm 下的文件', flash + '多个进程共用 RAM 专家区。'),
    path('expert-profile', engine, 'data/profiles/<arch>-<layers>x<experts>.prof', '专家配置文件路径', flash + '指定模型启动时优先放入显存的专家。'),
    path('expert-profile-save', engine, off, '输出文件路径', flash + '保存运行期间学习到的专家布局。需要自适应专家调优。'),
    integer('expert-profile-save-every', engine, '10 分钟', '≥ 0；0 只在退出时保存', '定期保存专家布局的时间间隔。', 0),
    flag('resident-cpu-experts', engine, 'Off；resident-experts 可隐含开启', flash + '配合 mmap-experts 将驻留专家留在普通 RAM。'),
    flag('vram-elastic', engine, off, flash + '分段保留专家缓存，允许服务运行期间调整显存分配。'),
    integer('vram-segment-mib', engine, '512 MiB', '≥ 64 MiB', '启用弹性显存时，每段缓存的大小。', 64),
    choice('ple-io', engine, 'direct', 'direct ram', 'Qwen4-35B-A3B、DeepSeek、Hy4 等带 n-gram 表的模型。指定从 SSD 读取还是把整张表锁到 RAM。'),
    integer('ple-row-cache', engine, '1048576 行', '≥ 0 行；0 关闭', 'Qwen4-35B-A3B 的 n-gram 行缓存；每行约 90 字节。', 0),
    integer('ple-inflight', engine, '256', '≥ 1', 'Qwen4-35B-A3B 直读 n-gram 表时，允许等待完成的 SSD 读取数。', 1),
    item('expert-cache', engine, 'mixed', auto, 'auto 或 ≥ 0 的整数', '显存中的专家数量。auto 根据剩余空间计算；指定数量时须完整容纳。', { options: ['auto'], min: 0, whole: true }),
    integer('ram-reserve-mib', engine, '2048 MiB', '≥ 0 MiB；0 关闭保护', '为系统和其他程序保留的内存。', 0),
    integer('adapt-every', engine, '服务模式 1；split 4', '≥ 0 个窗口；0 关闭', flash + '每隔多少解码窗口触发一次专家布局调整。', 0),
    integer('adapt-swaps', engine, '96', '≥ 0；0 关闭', flash + '每轮最多移动到主卡的专家数。', 0),
    integer('peer-adapt-swaps', engine, '继承 adapt-swaps', nonnegative, flash + '每轮最多移动到副卡的专家数。', 0),
    number('adapt-decay', engine, '0.85；split 为 0.7', '数值', flash + '每次调整前对历史路由统计应用的衰减系数。')
  ]]
];
groups.push(
  ['diagnostics', '服务诊断', 'diagnostics', [
    flag('profile', engine, off, '记录每次请求各 GPU 阶段的耗时，会引入测量开销。'),
    flag('wait-stats', engine, off, '输出解码循环的主机等待耗时。'),
    item('gap-warnings', engine, 'mixed', 'Off；debug 开启时默认阈值为 50 ms', 'true、false、all 或非负整数毫秒',
      '记录超过阈值的解码间隔及原因。all 放开每槽限制。', { options: ['true', 'false', 'all'], min: 0, whole: true }),
    item('trace-ring', engine, 'mixed', 'Off；开启时默认 10 秒', 'true、false 或 1–60 秒',
      '将近期引擎事件暂存在内存中，可用 POST /v1/trace 导出。', { options: ['true', 'false'], min: 1, max: 60, whole: true }),
    path('trace-dir', engine, 'basalt-traces', '目录路径', '设置诊断记录的输出目录。'),
    integer('trace-gap-ms', engine, off, '正整数毫秒', '达到解码间隔阈值后自动导出诊断记录，最多每分钟一次。', 1),
    flag('decode-timing', engine, off, '输出每次请求在解码各阶段的耗时。'),
    path('draft-log', engine, off, '文件路径', '逐个推测解码窗口记录宽度和接受数量。'),
    flag('reproducible', engine, off, '诊断时用固定成本和规则替代实测时序来调度和分配专家。'),
    integer('diag-gpu-cut', engine, '按 GPU 份额决定', nonnegative, '在 split 模式下指定第二张卡负责的起始层。', 0),
    flag('diag-gpu-same', engine, off, '在 GPU 0 上运行 split 的两个阶段，作为对照诊断。'),
    flag('diag-main-card-bits', engine, off, '让其他 GPU 使用主卡的计算算法和规划，便于逐位对照。'),
    flag('diag-fixed-experts', engine, off, '诊断时将当前提示词使用的专家放到 GPU 上，固定窗口计算位置。'),
    flag('diag-tier-frozen', engine, off, '在模型加载后禁止专家层级迁移，用于重复性测试。'),
    text('diag-drafter-gpu', engine, '由引擎分配', 'GPU 编号或设备标识', '为 DeepSeek 的草稿模型指定设备。'),
    flag('force-zero-doorbell', engine, off, '调度故障注入测试，会故意产生错误输出。'),
    integer('ple-delay-us', engine, '0', '非负整数微秒', '测试时人为延迟 PLE 表读取。', 0),
    path('ppl-base', engine, none, '文件路径', '为困惑度诊断请求指定参考数据。'),
    path('ppl-out', engine, none, '文件路径', '输出困惑度和逐 Token 评分诊断的结果。'),
    text('exp', engine, off, 'NAME=VALUE，多个选项用逗号分隔', '设置引擎实验功能开关，名称和行为随版本变化。')
  ]],
  ['prompt', '提示词预填充', 'prompt-processing', [
    item('prefill', engine, 'mixed', auto, 'auto、auto:8192、auto:16384、auto:32768 或正整数 Token', flash + '指定每个预填充块的大小。', { options: ['auto', 'auto:8192', 'auto:16384', 'auto:32768'], min: 1, whole: true }),
    number('prefill-cpu-share', engine, '0.6', rate, flash + '把流式读取的提示词专家计算按比例分给 CPU。', 0, 1),
    integer('short-read', engine, '64 Token', '≥ 0；0 关闭', flash + '把不超过指定长度的新提示词交给解码窗口读取。', 0),
    flag('no-prompt-skip', engine, off, 'DeepSeek。预填充时让每行通过全部层，结果等价，但计算量更大。')
  ]],
  ['drafting', '草稿与推测解码', 'drafting', [
    integer('spec', engine, 'MTP / Inkling / ERNIE 为 8；DeepSeek / Hy4 为 6；Qwen3.8-27B 为 16；其余 0',
      '非负整数；0 或 1 关闭；Qwen3.8-27B 上限 16', '每一轮最多验证的草稿 Token 数。', 0),
    choice('dmtp-weights', engine, 'nvfp4', 'nvfp4 bf16', 'DMTP 草稿模型投影权重格式。'),
    choice('drafter', engine, '单卡 dflash2；多卡 mtp', 'dflash2 mtp dmtp', '为 Qwen4-35B-A3B 选择草稿器。dmtp 需要匹配的混合草稿权重，层切分不支持 dflash2。'),
    path('draft-vocab', engine, 'data/draft-vocab/inkling2-dflash2.txt', '文件路径或 none', 'Inkling 2 Mini 的 DFlash 2 草稿词表；none 表示计算整个词表。'),
    choice('draft-experts', engine, '32', '0 32 64 96 128', 'DeepSeek 草稿阶段保留的专家数。0 表示全部 128。', { numericOptions: true }),
    integer('suffix-draft', engine, '3 Token', '≥ 0；0 表示只使用草稿器', rope + '找到长度至少为指定数值的历史匹配片段后，据此填充草稿窗口。', 0),
    integer('mtp-max-t', engine, '0（继承 spec）', nonnegative, flash + '单独限制 MTP 草稿窗口长度。', 0),
    integer('mtp-window', engine, '32768 单元', '≥ 0；0 使用所有单元', flash + 'MTP 草稿器可关注的末尾 KV 单元数。', 0),
    item('relaxed-drafting', engine, 'mixed', off, 'true 或 0–1', flash + '允许接受达到指定概率的草稿。在采样模式下会改变输出。', { options: ['true'], min: 0, max: 1 }),
    item('route-tail-skip', engine, 'mixed', off, 'true 或 1–9', flash + '跳过低排名且各 GPU 均未持有的专家，需要设备端 MoE 尾部计算。会改变输出。', { options: ['true'], min: 1, max: 9, whole: true }),
    item('route-prior', engine, 'mixed', off, 'true 或 0–16', flash + '给已持有的专家增加路由分，需设备端 MoE 尾部计算。会改变输出。', { options: ['true'], min: 0, max: 16 })
  ]],
  ['slots', '并发与会话缓存', 'slots', [
    integer('max-running', entry, '模型所支持的上限，至多 64', '1–64；GLM / ERNIE 单槽不接受该参数', '限制同时运行的请求数。', 1, 64),
    flag('kv-pool', entry, 'On', '由并发槽共享 KV 池。关闭时每槽按完整上下文预分配，需要 max-running ≥ 2；DeepSeek 不接受关闭。'),
    integer('prompt-cache', engine, '6', '≥ 0；0 关闭', '每个会话保存的检查点数量，用于复用已有前缀。', 0),
    integer('checkpoint-pool-mib', engine, '4096 MiB', 'MiB，非负整数；受系统 RAM 限制', '为所有槽的检查点预留的锁页内存。', 0),
    choice('conversation-cache-page-lock',engine,'on','on off','是否锁定已转存会话的内存页。关闭后允许系统换页。'),
    choice('conversation-cache-park-mode',engine,auto,'auto stream image','auto 在内存不足时直接转存至磁盘，stream 流式写入，image 先在内存中复制完整会话。'),
    integer('conversation-idle-seconds',engine,'0','≥ 0 秒，0 不主动释放','会话空闲达到阈值后从显存移出，尽可能保存在内存或磁盘。',0),
    integer('prompt-cache-every', engine, '16384 Token', '≥ 0；0 关闭', '在预填充中每隔多少 Token 保存一次检查点。', 0),
    integer('prompt-cache-root', engine, '2048 Token', '≥ 0；0 关闭', '系统提示词长度达到此阈值时保存根检查点。', 0),
    integer('turn-token', engine, '248045', 'Token ID，非负整数', '识别消息回合开始的 Token ID。', 0),
    integer('tail-role-token', engine, '-1（关闭）', 'Token ID 或 -1', '识别可纳入根检查点的短角色开头。', -1),
    integer('conversation-cache-mib', engine, '0（关闭）', 'MiB，非负整数', '在 RAM 中保留已停放会话的预算。', 0),
    integer('conversation-cache-prefault-mib', engine, '0（关闭）', 'MiB，非负整数', '为 Qwen4 停放会话在后台预先准备主机内存缓冲区。', 0),
    choice('conversation-cache-eviction', engine, 'lru', 'lru value', '内存不足时，lru 淘汰最久未使用的会话，value 优先淘汰每 MiB 可节省的提示词计算最少的会话。'),
    integer('conversation-cache-disk-min-tokens', engine, '由模型决定，多数为 8192', nonnegative, '达到此 Token 数才将会话写入磁盘，不影响内存缓存。', 0),
    integer('conversation-cache-disk-queue-mib', engine, '4096 MiB', 'MiB，非负整数', '限制排队写入磁盘的会话占用的内存。单个会话超过预算时跳过写入。', 0),
    integer('conversation-cache-slots', engine, '4', nonnegative, '停放会话使用的缓存槽数。', 0),
    integer('conversation-cache-min-free-mib', engine, '2560 MiB', 'MiB，非负整数', '保存会话时须为系统保留的空闲内存。', 0),
    integer('conversation-cache-min-tokens', engine, '0', nonnegative, '符合停放条件的会话最少需要多少 Token。', 0),
    integer('conversation-cache-disk-mib', engine, '0（关闭）', 'MiB，非负整数', '磁盘上持久化停放会话的预算。', 0),
    path('conversation-cache-dir', engine, '模型缓存目录', '目录路径', '将该模型的会话缓存写到其他目录。')
  ]],
  ['vision', '视觉与视频', 'vision', [
    integer('vision-cache-mib',entry,'1024 MiB','≥ 0 MiB','每个编码器缓存图片和视频的预算。0 表示用完即释放。',0),
    path('vision-exe', entry, '引擎旁的 basalt-vision 可执行文件', '可执行文件路径', '指定独立视觉编码器路径。vision 选择 cpu 或 GPU 编号时生效。'),
    flag('media-cache', entry, off, '在支持的模型上配合 vision dynamic 复用内存中的图像嵌入，减少重复编码。'),
    item('vision', entry, 'mixed', off, 'off、dynamic、cpu 或 GPU 编号', '为有视觉投影器的模型设置编码方式。GPU 编号使用独立视觉进程。单图上限 32 MiB 和 6400 万像素。', { options: ['off', 'dynamic', 'cpu'], min: 0, whole: true, stringNumber: true }),
    list('image-url-host', server, none, '每行一个 HOST 或 HOST:PORT', '允许远端请求指定这些主机上的 HTTP(S) 图片或视频。'),
    list('image-dir', server, none, '每行一个目录路径', '允许远端请求读取这些目录中的媒体文件。'),
    flag('image-remote-only', server, off, '对本机请求也应用远端媒体访问规则。'),
    integer('video-max-tokens', entry, '由模型决定；否则 8192', '64–262144', '限制一个视频的所有帧占用的视觉 Token。需要模型支持、已启用视觉和 FFmpeg。', 64, 262144)
  ]],
  ['vectors', '控制向量', 'control-vectors', [
    path('control-vector', engine, off, 'GGUF 文件路径', flash + '加载一个缩放系数为 1 的残差控制向量。'),
    text('control-vector-scaled', engine, off, 'FILE:SCALE[,...]', flash + '按各自权重叠加控制向量。'),
    text('control-vector-layer-range', engine, '第 1 层至最后一层', 'A B，两个层编号', flash + '将控制向量限制在给定的起止层。', { format: 'layers' }),
    choice('cvec-mode', engine, 'add', 'add project', '选择向残差添加向量，或将该方向的分量投影移除。'),
    choice('cvec-dir', engine, 'per-layer', 'per-layer single:L', '各层使用自己的向量，或将模型第 L 层的向量用于全部目标层。', { prefix: 'single:' })
  ]],
  ['mock', '模拟服务', 'server', [
    flag('mock-engine', server, off, '用脚本化引擎启动 API 测试服务，此模式不需要真实模型。'),
    list('script', server, '简短问候语', '每行一条回复，最后一条会重复', '设置模拟服务依次返回的回复。'),
    path('tokenizer', server, 'pack/full/tokenizer；找不到时按字节分词', '分词器目录路径', '给模拟引擎指定用于计数的分词器。')
  ]]
);

const fields = Object.fromEntries(groups.flatMap(([, , , options]) => options.map(option => [option.key, option])));
module.exports = { groups, fields, mainOnly };
