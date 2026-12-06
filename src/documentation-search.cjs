const { parentPort, workerData } = require('node:worker_threads');

const { pages, pattern, limit } = workerData;
const expression = new RegExp(pattern, 'gimu');
const results = [];
let truncated = false;

search:
for (const [path, source] of pages) {
  let line = 0;
  let lineStart = 0;
  let nextLine = source.indexOf('\n');
  for (const match of source.matchAll(expression)) {
    if (results.length >= limit) {
      truncated = true;
      break search;
    }
    while (nextLine !== -1 && nextLine < match.index) {
      line++;
      lineStart = nextLine + 1;
      nextLine = source.indexOf('\n', lineStart);
    }
    const end = nextLine < 0 ? source.length : nextLine;
    const excerptStart = Math.max(lineStart, match.index - 85);
    results.push({ path, line, column: match.index - lineStart, excerpt: source.slice(excerptStart, Math.min(end, excerptStart + 200)).trim() });
  }
}
parentPort.postMessage({ results, truncated });
