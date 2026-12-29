// Basalt release model guides through v0.12.0.
// Only paths supplied by the native picker are passed as additional arguments.
const recipes = {};
const checkpoints = new Map();
function recipe(id, label, kind, flags = [], needs = [], optional = [], repos = []) {
  recipes[id] = { label, kind, flags, needs, optional };
  for (const repo of repos) checkpoints.set(repo.toLowerCase(), id);
}
recipe('deepseek41','DeepSeek V4.1 Flash 1017 / 1214 · GGUF','gguf',[],[],['mmproj','dspark']);
recipe('glm-5-3-flash','GLM 5.3 Flash · GGUF','gguf');
recipe('inkling-ud','Inkling 2 Mini · Unsloth UD GGUF','gguf',['--compat-bf16'],[],['mmproj']);
recipe('mistral5','Mistral 5 Nano Preview · MXFP4','checkpoint',[],[],[],['mistralai/NemoChonk-Nano-95B-A7B-Preview']);
recipe('muse','Muse Glimmer 1.5 30B · NVFP4','checkpoint',[],[],['drafter'],['meta-models/Muse-Glimmer-1.5-30B-NVFP4']);
recipe('muse-mx','Muse Glimmer 1.5 30B · BF16 → MXFP8','checkpoint',[],['vision-from','drafter'],[],['meta-models/Muse-Glimmer-1.5-30B','meta-models/Muse-Glimmer-1.5-30B-BF16']);
recipe('inkling-gguf','Inkling 2 Mini · BF16 / F16 / Q8_0 / GSQ-RCO','gguf',[],[],['mmproj']);
recipe('hy41','Hy4.1 Flash · BF16 GGUF → Q6_K / Q5_K','gguf',['--name','Hy4.1-flash Q6_K-Q5_K'],['hf-dir','mmproj'],['dfly']);
recipe('hy41-text','Hy4.1 Flash · BF16 GGUF → Q6_K / Q5_K 纯文本','gguf',['--name','Hy4.1-flash Q6_K-Q5_K','--no-vision'],['hf-dir'],['dfly']);
recipe('hy41-nv','Hy4.1 Flash · BF16 GGUF → NVFP4','gguf',['--name','Hy4.1-flash NVFP4','--nvfp4'],['hf-dir','mmproj'],['dfly']);
recipe('hy4-q4','Hy4 Flash · Q4_K_M','gguf',[],['hf-dir']);
recipe('hy4-bf16','Hy4 Flash · BF16 → NVFP4','gguf',['--nvfp4'],['hf-dir','mmproj'],['dfly']);
recipe('qwen38-fn-gguf','Qwen3.8 Flash-Next · GGUF + mmproj','gguf',['--compat-bf16'],['mmproj'],['mtp-source','mtp-dense','draft-vocab']);
recipe('qwen4-gguf','Qwen4 35B A3B · Q8_0 + 基础包','gguf',['--compat-bf16'],['sections-from']);
recipe('qwen36-35b-a3b','Qwen3.6 35B A3B · BF16 → NVFP4','checkpoint',[],[],[],['Qwen/Qwen3.6-35B-A3B']);
recipe('inkling2','Inkling 2 Mini · NVFP4 + MTP','checkpoint',[],[],['dflash2'],['thinkingmachines/Inkling-2-Mini']);
recipe('ernie55','ERNIE 5.5 Flash Preview · MXFP4','checkpoint',[],[],[],['baidu/ERNIE-5.5-Flash-Preview']);
recipe('glm-nv','GLM 5.3 Flash · NVIDIA NVFP4','checkpoint',[],['sections-from'],[],['nvidia/GLM-5.3-Flash-NVFP4']);
recipe('inkling-bf16','Inkling 2 Mini · BF16 主干','checkpoint',['--trunk','bf16'],[],['dflash2']);
recipe('qwen4-pre','Qwen4 35B A3B · RadixArk NVFP4 / Qwen FP8','checkpoint',[],[],['drafter'],['RadixArk/Qwen4-35B-A3B-NVFP4','Qwen/Qwen4-35B-A3B-FP8']);
// Do not enable --stream-shards. It deletes source weights after reading them.
recipe('deepseek-native','DeepSeek V4.1 Flash 1017 / 1214 · MXFP4 + MXFP8 + BF16','checkpoint',[],[],[],['deepseek-ai/DeepSeek-V4.1-Flash-1214','deepseek-ai/DeepSeek-V4.1-Flash-1017']);
recipe('deepseek-nv','DeepSeek V4.1 Flash 1017 · NVIDIA NVFP4','checkpoint',[],['sections-from'],[],['nvidia/DeepSeek-V4.1-Flash-1017-NVFP4']);
recipe('qwen38-27b','Qwen3.8 27B · QUASAR / NVIDIA NVFP4','checkpoint',[],[],['drafter'],['QUASAR-QAT/Qwen3.8-27B-QUASAR-NVFP4','nvidia/Qwen3.8-27B-NVFP4']);
recipe('qwen38-fn','Qwen3.8 Flash-Next · NVFP4 / QAD / FP4-Local','checkpoint',[],['sections-from'],[],['nvidia/Qwen3.8-Flash-Next-NVFP4','nvidia/Qwen3.8-Flash-Next-NVFP4-QAD','nvidia/Qwen3.8-Flash-Next-FP4-Local']);
recipe('qwen38-q8','Qwen3.8 Flash-Next · NVFP4 + Q8_0','checkpoint',['--dense-q8-0'],['sections-from']);
recipe('qwen4','Qwen4 35B A3B · BF16 → NVFP4','checkpoint',['--ple-q','iq4_nl'],[],['expert-stats','drafter'],['Qwen/Qwen4-35B-A3B']);
recipe('qwen4-mx','Qwen4 35B A3B · MXFP8 + Q8_0','checkpoint',['--experts-mxfp8','0-39','--dense-q8-0','--ple-q','q8_0','--head-i8'],[],['drafter']);
for (const size of ['12B','26B-A4B','31B']) {
  recipe('gemma4-'+size,'Gemma 4 '+size+' · BF16','checkpoint',size==='31B'?['--mlp-nvfp4']:[],[],['drafter'],['google/gemma-4-'+size+'-it']);
}
recipe('qwen38-exl3','Qwen3.8 Flash-Next · EXL3','exl3',[],['sections-from'],[],['turboderp/Qwen3.8-Flash-Next-exl3']);
recipe('qwen4-exl3','Qwen4 35B A3B · EXL3','exl3',['--ngram-from-base'],['sections-from'],[],['turboderp/Qwen4-35B-A3B-exl3']);

const fields = {
  'vision-from':['Muse NVFP4 官方视觉权重目录'],
  'sections-from':['基础 .basalt 包','basalt'], 'hf-dir':['腾讯 Hy4 / Hy4.1-flash 原始 checkpoint 目录'],
  mmproj:['视觉投影','gguf'], dspark:['DSpark 草稿模型','gguf'], dfly:['DFly2 / 2.1 草稿权重（Hy4.1 第 132 分片）','safetensors'],
  drafter:['配套草稿模型目录（Assistant / DFlash2 / UBTree）'], dflash2:['DFlash2 目录'],
  'expert-stats':['校准统计','npz'], 'mtp-source':['MTP 来源目录'], 'mtp-dense':['MTP Dense 权重','safetensors'],
  'draft-vocab':['草稿词表','txt']
};
function ggufType(name) {
  if (/^DeepSeek-V4\.1-Flash(?:-1017|-1214)?-(?:UD-)?(?:IQ|Q|TQ|MXFP|BF16|F16)/i.test(name)) return 'deepseek41';
  if (/^GLM-?5\.3-Flash-(?:UD-)?(?:IQ|Q|TQ|MXFP|BF16|F16)/i.test(name)) return 'glm-5-3-flash';
  if (/^Inkling-?2-Mini.*-UD-(?:IQ|Q)/i.test(name)) return 'inkling-ud';
  if (/^Inkling-2-Mini.*(?:BF16|F16|Q8_0|GSQ|RCO|IQ|Q2_0)/i.test(name)) return 'inkling-gguf';
  if (/^Hy4[._-]?1-flash-BF16$/i.test(name)) return 'hy41';
  if (/^Hy4-flash-Q4_K_M$/i.test(name)) return 'hy4-q4';
  if (/^Hy4-flash-BF16$/i.test(name)) return 'hy4-bf16';
  if (/^Qwen4-35B-A3B-Q8_0$/i.test(name)) return 'qwen4-gguf';
  if (/^Qwen3\.8-(?:Flash-Next|FN)-(?:UD-)?(?:IQ|Q|BF16|F16)/i.test(name)) return 'qwen38-fn-gguf';
}
function supported(doc,tag) {
  if(doc==='qwen36-35b-a3b' && require('./catalog.cjs').compareVersions(tag,'0.12.0')>=0) return false;
  const min = {'hy41-text':'0.12.0',hy41:'0.12.0','hy41-nv':'0.12.0',mistral5:'0.9.0','inkling-ud':'0.9.0',muse:'0.10.0','muse-mx':'0.11.0'};
  return !Object.hasOwn(min,doc) || require('./catalog.cjs').compareVersions(tag,min[doc])>=0;
}
module.exports = { supported, recipes, checkpoints, fields, ggufType };
