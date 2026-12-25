import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUDGET_KB = 175;
const STRETCH_KB = 160;

const FORBIDDEN_FILENAME_RE = /ChatContainer|hls\.js|antd|rc-dropdown/i;

const FORBIDDEN_PATTERNS = [
	{ label: 'antd runtime', re: /ant-btn|ant-dropdown|ant-modal|@ant-design\/cssinjs|antd-cssinjs/ },
	{ label: 'rc-dropdown/rc-menu', re: /rc-dropdown|rc-menu/ },
	{ label: 'hls.js', re: /Hls\.Events|hls\.js/ },
	{ label: 'ChatContainer impl', re: /ChatTextField|ChatMessageList|chat-text-field/ },
];

const staticWeb = path.resolve(__dirname, '../../static/web');
const outWeb = path.resolve(__dirname, '../out');
const webDir = fs.existsSync(path.join(outWeb, 'index.html')) ? outWeb : staticWeb;
const htmlPath = path.join(webDir, 'index.html');

if (!fs.existsSync(htmlPath)) {
	console.error(`check-viewer-bundle: index.html not found at ${htmlPath}`);
	process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');
const seeds = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map(m => m[1]))];

// Follow static ES imports from seed chunks to capture the full initial load graph.
const visited = new Set();
const queue = [...seeds];
const STATIC_IMPORT_RE = /(?:^|[;\n}])\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+\.js)['"]/g;

while (queue.length > 0) {
	const rel = queue.shift();
	if (visited.has(rel)) continue;
	const full = path.join(webDir, rel.replace(/^\//, ''));
	if (!fs.existsSync(full)) continue;
	visited.add(rel);
	const code = fs.readFileSync(full, 'utf8');
	for (const match of code.matchAll(STATIC_IMPORT_RE)) {
		const resolved = '/' + path.posix.normalize(path.posix.join(path.posix.dirname(rel.replace(/^\//, '')), match[1]));
		if (!visited.has(resolved)) {
			queue.push(resolved);
		}
	}
}

function stripDynamicSpecifiers(code) {
	return code
		.replace(/__vite__mapDeps\([^)]*\)/g, '')
		.replace(/\.f=\[[^\]]*\]/g, '')
		.replace(/const\s+__vite__mapDeps[\s\S]*?\];/g, '')
		.replace(/\bimport\([^)]*\)/g, '');
}

let totalGz = 0;
let totalRaw = 0;
const violations = [];

console.log(`Viewer initial JS graph from ${path.relative(process.cwd(), htmlPath)} (${visited.size} chunk(s)):`);
for (const rel of visited) {
	const buf = fs.readFileSync(path.join(webDir, rel.replace(/^\//, '')));
	const gz = zlib.gzipSync(buf).length;
	totalRaw += buf.length;
	totalGz += gz;
	console.log(`  ${rel}  raw=${(buf.length / 1024).toFixed(1)}KB  gz=${(gz / 1024).toFixed(1)}KB`);
	if (FORBIDDEN_FILENAME_RE.test(path.posix.basename(rel))) {
		violations.push(`${rel} filename matches forbidden initial chunk pattern`);
	}
	const text = stripDynamicSpecifiers(buf.toString('utf8'));
	for (const pat of FORBIDDEN_PATTERNS) {
		if (pat.re.test(text)) {
			violations.push(`${rel} contains forbidden pattern: ${pat.label}`);
		}
	}
}

const totalGzKB = totalGz / 1024;
console.log(`TOTAL_INITIAL_JS_RAW_KB=${(totalRaw / 1024).toFixed(1)}`);
console.log(`TOTAL_INITIAL_JS_GZ_KB=${totalGzKB.toFixed(1)} (gate <= ${BUDGET_KB}KB, stretch <= ${STRETCH_KB}KB)`);

if (totalGzKB > BUDGET_KB) {
	violations.push(`Initial JS gzip ${totalGzKB.toFixed(1)}KB exceeds budget ${BUDGET_KB}KB`);
}

if (violations.length > 0) {
	console.error('\nBundle check FAILED:');
	for (const v of violations) {
		console.error('  - ' + v);
	}
	process.exit(1);
}

console.log(
	totalGzKB <= STRETCH_KB
		? 'Bundle check PASSED (stretch goal achieved!).'
		: 'Bundle check PASSED (within gate budget).',
);
