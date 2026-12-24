// 从 assets/icon.svg 生成 icon.ico 和 icon.png：npm run icons
// 借 Electron 自带的浏览器来画，不用再装图片处理的依赖。改了 SVG 才需要重跑。
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../src/core/paths.js';

const ASSETS = path.join(PROJECT_ROOT, 'assets');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/** 小尺寸用位图、大尺寸用 PNG，这是各种 Windows 程序都认的写法。 */
function bitmap(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      const to = ((size - 1 - y) * size + x) * 4;
      [pixels[to], pixels[to + 1], pixels[to + 2], pixels[to + 3]] = [rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]];
    }
  }
  // 32 位位图靠透明通道，掩码留空即可，但长度必须对。
  return Buffer.concat([header, pixels, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
}

function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head[at] = head[at + 1] = size % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}

async function build() {
  const window = new BrowserWindow({ show: false });
  await window.loadURL('about:blank');
  const source = `data:image/svg+xml;base64,${readFileSync(path.join(ASSETS, 'icon.svg')).toString('base64')}`;
  const draw = (size) => window.webContents.executeJavaScript(`(async () => {
    const image = new Image(${size}, ${size});
    image.src = ${JSON.stringify(source)};
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: ${size}, height: ${size} });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, ${size}, ${size});
    return { png: canvas.toDataURL('image/png').split(',')[1], rgba: [...context.getImageData(0, 0, ${size}, ${size}).data] };
  })()`);

  const images = [];
  for (const size of SIZES) {
    const { png, rgba } = await draw(size);
    images.push({ size, data: size >= 128 ? Buffer.from(png, 'base64') : bitmap(size, rgba) });
  }
  writeFileSync(path.join(ASSETS, 'icon.ico'), ico(images));
  writeFileSync(path.join(ASSETS, 'icon.png'), Buffer.from((await draw(512)).png, 'base64'));
  console.log(`已生成 icon.ico（${SIZES.join('、')}）和 icon.png（512）`);
  app.quit();
}

// 不能在顶层 await app.whenReady()：Electron 要等入口文件加载完才发 ready，会互相等死。
app.whenReady().then(build).catch((error) => { console.error(error); app.exit(1); });
