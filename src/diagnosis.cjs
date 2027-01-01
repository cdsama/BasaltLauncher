const rules=[
  [/out of memory|cuda_error_out_of_memory|显存不足|分配失败/i,'内存分配失败','运行显存规划，核对 GPU 可用空间、KV 缓存和并发槽数。'],
  [/broadcast_streams|during capture|cuda graph/i,'CUDA 图捕获异常','检查首次出现的 CUDA 错误、显存余量和驱动版本。后续 capture 报错可能是连带错误。'],
  [/no kernel image|driver version is insufficient|unsupported gpu/i,'GPU 或驱动不兼容','核对显卡架构、驱动和安装的引擎版本。'],
  [/address already|端口.*占用|EADDRINUSE/i,'端口冲突','检查服务端口和独立网页端口。'],
  [/unauthorized|\b401\b|密钥.*失败/i,'认证失败','核对客户端密钥及 api-key-file 可读性。'],
  [/context length|context overflow|上下文.*超/i,'上下文超限','检查输入长度、工具历史与输出预算。'],
  [/\b413\b|payload too large/i,'请求体过大','缩小附件或核对 max-payload-mib。'],
  [/\b429\b|queue full|queue timeout/i,'队列繁忙','检查排队情况、max-queue 和 queue-timeout。'],
  [/no space left|ENOSPC|磁盘空间不足/i,'磁盘空间不足','检查下载、缓存和临时目录所在磁盘。'],
  [/truncated|被截断|分片.*不|checksum mismatch/i,'模型或文件不完整','在模型详情中检查全部分片，重新下载损坏文件。'],
  [/ModuleNotFoundError|No module named|python.*失败/i,'Python 环境异常','检查 Python 路径、引擎环境和依赖下载代理。'],
  [/permission denied|EACCES|不可写/i,'目录权限不足','检查模型与缓存目录是否可读写。'],
  [/no such file|文件不存在|文件缺失/i,'文件缺失','检查引擎、模型、适配器和配置中的本地路径。'],
  [/unknown option|unrecognized argument|unknown flag/i,'引擎参数不匹配','查看版本兼容性报告并重新扫描参数。']
];
function diagnose(detail,log){
  const text=[detail,String(log||'').slice(-24000)].join('\n');
  return rules.filter(([re])=>re.test(text)).map(([,title,tip])=>({title,tip}));
}
module.exports={diagnose};
