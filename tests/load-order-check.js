// Kiểm tra: nạp mọi src/*.gs theo thứ tự tên file (như Apps Script) không lỗi.
// Một file dùng biến toàn cục của file khác ngay lúc nạp (ngoài hàm) sẽ làm hỏng cả script trên Google.
// Chạy: node tests/load-order-check.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).sort();
const orders = [files, files.slice().reverse()];
let ok = true;
for (const order of orders) {
  const src = order.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n');
  try { vm.runInNewContext(src, {}, { filename: 'all.gs' }); }
  catch (e) { ok = false; console.log('LỖI khi nạp theo thứ tự ' + order[0] + '…: ' + e.message); }
}
console.log(ok ? 'OK: ' + files.length + ' file nạp được theo mọi thứ tự' : 'FAIL');
process.exit(ok ? 0 : 1);
