# Game Nhóm Online (`gamenhom.onrender.com`)

> **Nguyên tắc thiết kế số 1 (Mobile-First):** Người chơi chủ yếu chơi cùng nhau trên **điện thoại**. Mọi game và tính năng mới luôn ưu tiên tối ưu trải nghiệm điện thoại trước: khóa khung `100dvh` không cuộn màn hình, tự xoay ngang (Auto-Landscape) cho các game bài, hộp thoại mở toàn màn hình + nút `↩ Thu nhỏ` rõ ràng, vùng chạm to dễ bấm, mã phòng toàn số bật sẵn bàn phím số (`inputmode="numeric"`).

Web game chơi cùng bạn bè gồm 3 game đang mở:
1. **Tiến Lên** (Miền Nam & Theo nước Miền Bắc, 2–4 người + Bot AI)
2. **Cờ Caro** (15×15 / 19×19, Chặn 2 đầu / Tự do, 1v1 + Khán giả + Bot AI)
3. **Xì Dách** (2–6 người + Bot AI, Xì Bàng / Xì Dách / Ngũ Linh / Xét từng nhà)

## Chạy cục bộ (Local)
```bash
npm install
npm start
```
Mở trình duyệt tại `http://localhost:3000`.

## Chạy kiểm thử (Unit & Simulation Tests)
```bash
npm test
```

## Cấu trúc để dễ tích hợp vào web sẵn có
- `engine/tienLenEngine.js`: Engine luật thuần JS (UMD — dùng được cả Node.js lẫn trình duyệt), không phụ thuộc framework.
- `server/roomManager.js`: Toàn bộ logic phòng chơi & ván bài Socket.IO, dễ gắn vào bất kỳ Express/Socket.IO server nào có sẵn.
- `public/`: Giao diện web độc lập (`index.html`, `styles.css`, `app.js`), có thể nhúng trực tiếp bằng `<iframe>` hoặc mount vào route riêng (VD: `/tien-len`).
