# Quản lý công nợ — Connect Global

Web xem/sửa công nợ giống file Excel (4 tab: PHẢI THU, PHẢI TRẢ, TỔNG HỢP, LỊCH SỬ THANH TOÁN).

- **Admin** (1 tài khoản Google): sửa trực tiếp, chèn/xóa dòng, "Đánh dấu đã thanh toán", hoàn tác, quản lý người xem, sao lưu/nhập dữ liệu.
- **Người xem** (email do admin thêm): chỉ xem, tìm kiếm, in.
- Người lạ / email chưa được thêm: không xem được gì.

## Bảo mật — đọc kỹ

Repo này (và trang GitHub Pages) **chỉ chứa mã giao diện, không chứa số liệu**. Số liệu nằm trong Firestore và được bảo vệ bằng `firestore.rules` trên máy chủ Google:

| Ai | Đọc | Ghi |
|---|---|---|
| Admin (email trong rules) | có | có |
| Email trong danh sách `viewers` | có | **không** |
| Còn lại | không | không |

Không bao giờ commit: file seed `*.json`, file sao lưu, file Excel công nợ (đã chặn trong `.gitignore`). `firebase-config.js` chứa khóa web của Firebase — loại khóa này công khai theo thiết kế, không phải bí mật.

## Cài đặt lần đầu

1. **Firebase**: tạo dự án tại <https://console.firebase.google.com> (không cần bật Analytics).
   - *Authentication → Sign-in method*: bật **Google**.
   - *Authentication → Settings → Authorized domains*: thêm `<tài-khoản-github>.github.io`.
   - *Firestore Database*: tạo database (production mode).
   - *Firestore → Rules*: dán nội dung `firestore.rules`, **thay `ADMIN_EMAIL` bằng email Google của admin (chữ thường)**, bấm Publish.
   - *Project settings → Your apps → Web (`</>`)*: đăng ký app, copy `firebaseConfig` vào `firebase-config.js`.
2. **GitHub Pages**: đẩy repo lên GitHub → *Settings → Pages → Deploy from a branch → `main` / root*.
3. Mở trang, đăng nhập bằng Google của admin → bấm **⬆️ Nhập dữ liệu** → chọn file `CONG_NO_WEB_SEED.json`.
4. Bấm **👥 Người xem** để thêm email người được xem.

## Tạo file seed từ Excel

```bash
pip install openpyxl
python3 export_seed.py Quan_ly_cong_no_2026_NEW.xlsx CONG_NO_WEB_SEED.json
```

File seed chứa toàn bộ số liệu — chỉ giữ trên máy admin. Nhập lại seed sẽ **ghi đè** dữ liệu trên web.

## Dùng hàng ngày (admin)

1. **✏️ Bật chế độ sửa** → bấm đúp ô để sửa (công thức `=...` tự tính lại), chuột phải để chèn/xóa dòng, gắn link hóa đơn.
2. **✅ Đánh dấu đã thanh toán** (chọn dòng công nợ trước): tự cập nhật dòng công nợ (đã TT, ngày TT, trạng thái, màu xanh), tô màu dòng tương ứng ở TỔNG HỢP và thêm 1 dòng vào LỊCH SỬ THANH TOÁN. Số tiền nhỏ hơn "còn lại" = thanh toán một phần (giữ "⏳ Chưa TT").
3. **↶ Hoàn tác** (hoặc Ctrl+Z) quay lại tối đa 20 thao tác gần nhất.
4. Mỗi thao tác được lưu ngay lên Firestore (góc phải thanh công cụ hiện "Đã lưu"). Nếu có 2 nơi cùng sửa, web báo xung đột và tải lại bản mới nhất.
5. **💾 Sao lưu** tải file JSON toàn bộ dữ liệu (nhập lại được bằng "Nhập dữ liệu").

## Giới hạn bản 1

- Chưa có trình hướng dẫn "thêm kỳ mới" (thêm khối kỳ mới: chèn dòng + sao chép dòng mẫu thủ công).
- Chưa xuất ngược ra Excel (dùng Sao lưu JSON).
- Công thức hỗ trợ: `+ - * / ^ &`, so sánh, `SUM SUMIF COUNTIF COUNTA IF IFERROR ROUND VALUE SUBSTITUTE MAX MIN ABS AND OR NOT CONCATENATE LEN TRIM UPPER LOWER TODAY`.
