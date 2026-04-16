import esbuild from 'esbuild';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'dist', 'chrome-mv3');

// Clean output
if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });

async function build() {
  const isProd = !process.argv.includes('--watch');

  const sharedConfig = {
    bundle: true,
    format: 'esm',
    target: 'chrome110',
    external: ['chrome'],
    alias: { '@': path.join(__dirname, 'src') },
    minify: isProd,
    define: {
      'import.meta.env.MANIFEST_VERSION': '3',
      'import.meta.env.BROWSER': '"chrome"',
    },
    logLevel: 'info',
  };

  // 1. Build background service worker
  console.log('Building background.js...');
  await esbuild.build({
    ...sharedConfig,
    entryPoints: [path.join(__dirname, 'src/entrypoints/background.ts')],
    outfile: path.join(OUT, 'background.js'),
  });

  // 2. Build sidepanel React app
  console.log('Building sidepanel.js...');
  await esbuild.build({
    ...sharedConfig,
    entryPoints: [path.join(__dirname, 'src/entrypoints/sidepanel/main.tsx')],
    outfile: path.join(OUT, 'sidepanel.js'),
    jsx: 'automatic',
  });

  // 3. Build content script (separate entry, not bundled with sidepanel)
  console.log('Building content.js...');
  await esbuild.build({
    ...sharedConfig,
    entryPoints: [path.join(__dirname, 'src/entrypoints/content.ts')],
    outfile: path.join(OUT, 'content.js'),
  });

  // 4. Copy sidepanel HTML with script injection
  console.log('Copying sidepanel.html...');
  const htmlSrc = path.join(__dirname, 'src/entrypoints/sidepanel/index.html');
  let htmlContent = fs.readFileSync(htmlSrc, 'utf8');
  htmlContent = htmlContent.replace(
    '</body>',
    '  <script type="module" src="./sidepanel.js"></script>\n</body>'
  );
  // Add CSS link
  htmlContent = htmlContent.replace(
    '</head>',
    '  <link rel="stylesheet" href="./sidepanel.css">\n</head>'
  );
  fs.writeFileSync(path.join(OUT, 'sidepanel.html'), htmlContent);

  // 5. Copy CSS
  console.log('Copying styles...');
  const cssSrc = path.join(__dirname, 'src/styles/sidepanel.css');
  if (fs.existsSync(cssSrc)) {
    fs.copyFileSync(cssSrc, path.join(OUT, 'sidepanel.css'));
  }

  // 6. Generate placeholder icons
  console.log('Generating placeholder icons...');
  generateIcon(16);
  generateIcon(48);
  generateIcon(128);

  // 7. Create manifest.json with content_scripts and tabs permission
  console.log('Creating manifest.json...');
  const manifest = {
    manifest_version: 3,
    name: 'Agent0 Browser Assistant',
    description: 'AI-powered browser interaction and research insights for any website',
    version: '2.0.0',
    permissions: ['activeTab', 'scripting', 'storage', 'sidePanel', 'tabs'],
    host_permissions: ['<all_urls>'],
    action: {
      default_title: 'Interact with this page using Agent0',
    },
    side_panel: {
      default_path: 'sidepanel.html',
    },
    background: {
      service_worker: 'background.js',
      type: 'module',
    },
    content_scripts: [
      {
        matches: ['<all_urls>'],
        js: ['content.js'],
        run_at: 'document_idle',
      },
    ],
    icons: {
      16: 'icons/icon16.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png',
    },
  };
  fs.writeFileSync(
    path.join(OUT, 'manifest.json'),
    JSON.stringify(manifest, null, 2)
  );

  console.log('\n✅ Build complete! Output:', OUT);
  console.log('Files:');
  listFiles(OUT, '  ');
}

function listFiles(dir, prefix) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isFile()) {
      const size = (fs.statSync(fullPath).size / 1024).toFixed(1);
      console.log(`${prefix}${entry.name} (${size}KB)`);
    } else if (entry.isDirectory()) {
      console.log(`${prefix}${entry.name}/`);
      listFiles(fullPath, prefix + '  ');
    }
  }
}

function generateIcon(size) {
  const iconPath = path.join(OUT, 'icons', `icon${size}.png`);
  const width = size;
  const height = size;
  const bytesPerPixel = 3;

  // Build raw image data (blue square with filter bytes)
  const rawData = Buffer.alloc(height * (1 + width * bytesPerPixel));
  for (let y = 0; y < height; y++) {
    rawData[y * (1 + width * bytesPerPixel)] = 0; // filter byte
    for (let x = 0; x < width; x++) {
      const offset = y * (1 + width * bytesPerPixel) + 1 + x * bytesPerPixel;
      rawData[offset] = 59;      // R
      rawData[offset + 1] = 130;  // G
      rawData[offset + 2] = 246;  // B (blue)
    }
  }

  const compressed = zlib.deflateSync(rawData);
  const chunks = [];

  // PNG signature
  chunks.push(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  // IHDR chunk
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  chunks.push(createChunk('IHDR', ihdr));

  // IDAT chunk
  chunks.push(createChunk('IDAT', compressed));

  // IEND chunk
  chunks.push(createChunk('IEND', Buffer.alloc(0)));

  fs.writeFileSync(iconPath, Buffer.concat(chunks));
}

function createChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crcData = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcData), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

build().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
