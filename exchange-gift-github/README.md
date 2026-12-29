# Exchange Gift

Web đổi quà cho một nhóm chơi. Mỗi người đăng nhập, bấm Random để biết mình tặng quà cho ai và xem wishlist của người đó. Sau đó cả nhóm chơi "Ai ăn nhiều món hơn?" để xếp thứ tự đổi quà.

## Cài lên máy chủ nội bộ

Máy chủ cần [Node.js](https://nodejs.org) bản 22.13 trở lên. Web không dùng thư viện ngoài, nên không cần `npm install`.

1. Tải mã nguồn:

   ```
   git clone <địa chỉ repo> exchange-gift
   cd exchange-gift
   ```

2. Chép `.env.example` thành `.env`, điền password của Admin vào sau `ADMIN_PASSWORD=`. Chưa điền thì không ai đăng nhập Admin được.

3. Chạy web:

   ```
   node server.js
   ```

   Cửa sổ lệnh hiện các địa chỉ của web. Gửi địa chỉ có IP của máy chủ (dạng `http://192.168.x.x:3000`) cho mọi người.

Nếu máy khác không mở được, tường lửa của máy chủ đang chặn cổng. Trên Windows, mở PowerShell bằng quyền quản trị rồi chạy:

```powershell
New-NetFirewallRule -DisplayName "Exchange Gift" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

Web chỉ chạy khi cửa sổ lệnh còn mở. Đóng cửa sổ hoặc tắt máy thì web dừng, chạy lại `node server.js` là dùng tiếp được, dữ liệu vẫn còn.

## Tài khoản Admin

Admin là tài khoản có sẵn, không nằm trong file Excel. Admin import danh sách, ghép cặp, xem danh sách tặng - nhận và điều khiển trò chơi. Admin không đổi quà, không chơi, không xem được ma trận của ai.

Password của Admin nằm trong file `.env`. Quên hoặc muốn đổi thì sửa `ADMIN_PASSWORD` rồi chạy lại web, danh sách và kết quả vẫn còn.

## Lần đầu mở web

1. Ở trang đăng nhập, chọn **Admin** rồi nhập password.
2. Bấm **Tải file mẫu** và điền danh sách người chơi.
3. Bấm **Import Excel** và chọn file. Nếu có dòng lỗi, sửa trong Excel rồi chọn lại file. Hết lỗi thì bấm **Xác nhận**.
4. Bấm **Ghép cặp**, rồi báo mọi người vào random.

## Trò chơi "Ai ăn nhiều món hơn?"

Player chưa thấy gì về trò chơi cho đến khi admin bấm **Bắt đầu trò chơi**. Trong ván, màn hình của Admin hiện ai chưa xác nhận, đang tới lượt ai, còn bao nhiêu giây, ai chỉ còn thiếu 1 món và bảng xếp hạng.

1. Admin ghép cặp xong thì bấm **Bắt đầu trò chơi** ở trang chính. Màn hình của mọi người chuyển sang xếp ma trận.
2. Mỗi người xếp 25 món vào ma trận 5x5, tự chọn hoặc bấm **Random 25 món**, rồi bấm **Xác nhận ma trận**. Sửa lại được cho đến khi có thứ tự chọn món.
3. Admin bấm **Random thứ tự chọn món**, cần ít nhất 2 người đã xác nhận. Ai chưa xác nhận thì bị loại khỏi ván này và đổi quà sau cùng.
4. Admin bấm **Bắt đầu ăn**. Mỗi lượt có 60 giây để chọn 1 món. Hết giờ thì máy chọn ngẫu nhiên 1 món trong ma trận của người đó.
5. Ai ăn đủ 1 hàng ngang, dọc hoặc chéo thì thắng và không chọn món nữa. Những người thắng cùng lúc thì đồng hạng. Ván chơi dừng khi mọi người đều có hạng.
6. Hạng là lượt đổi quà. **Danh sách tặng - nhận** của admin xếp theo lượt này.

Admin tạm dừng được giữa ván. Bấm **Chơi ván mới** thì bảng xếp hạng cũ bị xóa, thứ tự đổi quà tính theo ván mới.

Máy chủ khởi động lại giữa ván thì ván chơi tự tạm dừng. Mọi người đăng nhập lại, admin bấm **Tiếp tục**.

Danh sách 100 món nằm trong `public/dishes.js`. Ma trận lưu món theo vị trí trong danh sách, nên chỉ sửa file này khi không có ván nào đang chơi. Danh sách phải có đúng 100 món, tên không trùng nhau.

## File Excel

Web đọc sheet đầu tiên. Dòng đầu là tên cột. Ai có trong file cũng là người chơi, không điền Admin vào đây.

| Cột | Cách điền |
| --- | --- |
| `id` | Bắt buộc, không trùng nhau |
| `name` | Bắt buộc |
| `password` | Bắt buộc |
| `wishlist` | Có thể để trống. Mỗi món một dòng, bấm Alt + Enter để xuống dòng trong ô. Dán link được |
| `receiver_ids` | Chỉ điền cho player đặc biệt: các id mà người này được phép tặng, ví dụ `P03, P04` |

File cũ còn cột `role` vẫn import được, web bỏ qua cột này.

Nên điền vào file mẫu. Các cột trong file mẫu đã ở định dạng Text, nên Excel không tự đổi `1/2` thành ngày hay bỏ số 0 ở đầu.

## Import lại

Admin bấm **Import Excel** ở trang chính. Web so file mới với danh sách đang dùng và liệt kê thay đổi.

- Đổi `name`, `password`, `wishlist`: giữ nguyên kết quả. Người bị đổi password phải đăng nhập lại.
- Thêm hoặc bớt người, đổi `receiver_ids`: phải xóa kết quả cũ và ghép lại. Trò chơi và thứ tự đổi quà cũng bị xóa. Web hỏi trước khi xóa.

Có người chơi quên password thì admin đổi password trong file Excel rồi import lại.

## Dữ liệu và bảo mật

- Danh sách, kết quả và ván chơi nằm trong `data/state.json`. Sao lưu file này nếu cần. Xóa thư mục `data` rồi chạy lại web là quay về lúc chưa có danh sách.
- `.gitignore` đã loại `data/`, `.env` và mọi file Excel. Không dùng `git add -f` với các file này.
- Password của người chơi chỉ lưu ở dạng băm. Web không giữ file Excel.
- Password của Admin nằm ở dạng chữ thường trong `.env`. Ai mở được file này thì đăng nhập Admin được.
- Ai mở được `data/state.json` trên máy chủ thì xem được toàn bộ kết quả ghép cặp và ma trận của mọi người.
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
