# Exchange Gift

Web đổi quà cho một nhóm chơi. Mỗi người đăng nhập, bấm Random để biết mình tặng quà cho ai và xem wishlist của người đó.

## Cài lên máy chủ nội bộ

Máy chủ cần [Node.js](https://nodejs.org) bản 22.13 trở lên. Web không dùng thư viện ngoài, nên không cần `npm install`.

1. Tải mã nguồn:

   ```
   git clone <địa chỉ repo> exchange-gift
   cd exchange-gift
   ```

2. Tạo mã thiết lập:

   ```
   node -e "console.log(crypto.randomUUID())"
   ```

3. Chép `.env.example` thành `.env`, dán mã vừa tạo vào sau `SETUP_CODE=`.

4. Chạy web:

   ```
   node server.js
   ```

   Cửa sổ lệnh hiện các địa chỉ của web. Gửi địa chỉ có IP của máy chủ (dạng `http://192.168.x.x:3000`) cho mọi người.

Nếu máy khác không mở được, tường lửa của máy chủ đang chặn cổng. Trên Windows, mở PowerShell bằng quyền quản trị rồi chạy:

```powershell
New-NetFirewallRule -DisplayName "Exchange Gift" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

Web chỉ chạy khi cửa sổ lệnh còn mở. Đóng cửa sổ hoặc tắt máy thì web dừng, chạy lại `node server.js` là dùng tiếp được, dữ liệu vẫn còn.

## Thiết lập lần đầu

1. Mở web, bấm **Tải file mẫu** và điền danh sách.
2. Nhập mã thiết lập, chọn file Excel, bấm **Xem trước danh sách**.
3. Nếu có dòng lỗi, sửa trong Excel rồi chọn lại file. Hết lỗi thì bấm **Xác nhận**.
4. Admin đăng nhập, bấm **Ghép cặp**, rồi báo mọi người vào random.

## File Excel

Web đọc sheet đầu tiên. Dòng đầu là tên cột.

| Cột | Cách điền |
| --- | --- |
| `id` | Bắt buộc, không trùng nhau |
| `name` | Bắt buộc |
| `password` | Bắt buộc |
| `role` | `admin` hoặc `player`, để trống là `player`. Cần ít nhất 1 admin, admin cũng tham gia chơi |
| `wishlist` | Có thể để trống. Mỗi món một dòng, bấm Alt + Enter để xuống dòng trong ô. Dán link được |
| `receiver_ids` | Chỉ điền cho player đặc biệt: các id mà người này được phép tặng, ví dụ `P03, P04` |

Nên điền vào file mẫu. Các cột trong file mẫu đã ở định dạng Text, nên Excel không tự đổi `1/2` thành ngày hay bỏ số 0 ở đầu.

## Import lại

Admin bấm **Import Excel** ở trang chính. Web so file mới với danh sách đang dùng và liệt kê thay đổi.

- Đổi `name`, `password`, `role`, `wishlist`: giữ nguyên kết quả. Người bị đổi password phải đăng nhập lại.
- Thêm hoặc bớt người, đổi `receiver_ids`: phải xóa kết quả cũ và ghép lại. Web hỏi trước khi xóa.

Có người quên password thì admin đổi password trong file Excel rồi import lại.

## Dữ liệu và bảo mật

- Danh sách và kết quả nằm trong `data/state.json`. Sao lưu file này nếu cần. Xóa thư mục `data` rồi chạy lại web là quay về bước thiết lập lần đầu.
- `.gitignore` đã loại `data/`, `.env` và mọi file Excel. Không dùng `git add -f` với các file này.
- Password chỉ lưu ở dạng băm. Web không giữ file Excel.
- Ai mở được `data/state.json` trên máy chủ thì xem được toàn bộ kết quả ghép cặp.
- Web chạy bằng `http`, nên password đi qua mạng nội bộ không được mã hóa. Dùng password riêng cho trò chơi, không dùng lại password công ty.
- Font chữ tải từ Google Fonts. Máy không có Internet vẫn dùng được web, nhưng chữ hiện bằng font có sẵn.

## Cập nhật mã nguồn

```
git pull
node server.js
```

Chạy test:

```
node --test "test/*.test.js"
```
