# Tiến Lên Miền Nam Online

Web game **Tiến Lên Miền Nam Online** (2–4 người chơi + AI Bot) theo luật chuẩn Việt Nam:
- Phân hạng **Nhất – Nhì – Ba – Bét** + luật **Hưởng sái**
- **Chặt Heo / Chặt Hàng** đầy đủ (`3 đôi thông`, `Tứ quý`, `4 đôi thông` **chặt không cần vòng**), hỗ trợ **Chặt chồng**
- **Tới Trắng** (Sảnh rồng, Tứ quý 2, 5 đôi thông, 6 đôi, ván đầu Tứ quý 3 / 3 đôi thông có 3♠)
- **Thối** (Heo đen/đỏ, 3 đôi thông, Tứ quý, 4 đôi thông) & **Cóng (Cháy)** + bảng điểm chip ảo
- Tạo phòng bằng mã 5 ký tự + link mời `?room=CODE`, không cần đăng ký tài khoản, hỗ trợ tải lại trang không mất bài.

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
