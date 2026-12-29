# Exchange Gift

Web đổi quà cho một nhóm chơi. Mỗi người đăng nhập, bấm Random để biết mình tặng quà cho ai và xem wishlist của người đó. Sau đó cả nhóm chơi "Ai ăn nhiều món hơn?" để xếp thứ tự đổi quà.

## Cài đặt (GitHub Pages + Supabase)

Giao diện ở `public/` chạy trên GitHub Pages, server và database ở `supabase/` chạy trên Supabase. Các lệnh chạy trong thư mục `exchange-gift-github`.

1. Trên Supabase mở **SQL Editor**, dán `supabase/schema.sql`, bấm **Run** (chỉ cần một lần).
2. Đặt password Admin và đưa server lên:

   ```
   npx supabase login
   npx supabase secrets set ADMIN_PASSWORD='password-kho-doan' --project-ref ogkzbcmqdpimcmisjdxu
   npx supabase functions deploy api --no-verify-jwt --project-ref ogkzbcmqdpimcmisjdxu
   ```

3. Trên GitHub: **Settings → Pages → Source**, chọn **GitHub Actions**. Mỗi lần push lên `main`, trang tự được đăng.

Nếu dùng tên miền riêng thì đặt thêm secret `ALLOWED_ORIGIN=https://ten-mien`.

## Tài khoản Admin

Admin là tài khoản có sẵn, không nằm trong file Excel. Admin import danh sách, ghép cặp, xem danh sách tặng - nhận và điều khiển trò chơi. Admin không đổi quà, không chơi, không xem được ma trận của ai. Đổi password bằng nút **Đổi password** ở trang chính (ít nhất 8 ký tự), các máy khác đang đăng nhập Admin sẽ bị đăng xuất. Quên password thì đặt secret `ADMIN_PASSWORD` thành một giá trị **khác** giá trị cũ rồi đăng nhập bằng giá trị đó.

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

Trang hỏi server vài giây một lần nên màn hình có thể trễ một chút. Nếu không ai mở web, các lượt quá giờ được chọn giúp ngay khi có người mở lại.

Danh sách 100 món nằm trong `public/dishes.js`, sửa xong chép sang `supabase/functions/api/dishes.js` rồi deploy lại (`board.js` cũng vậy). Ma trận lưu món theo vị trí trong danh sách, nên chỉ sửa file này khi không có ván nào đang chơi. Danh sách phải có đúng 100 món, tên không trùng nhau.

## File Excel

Web đọc sheet đầu tiên. Dòng đầu là tên cột. Ai có trong file cũng là người chơi, không điền Admin vào đây.

| Cột | Cách điền |
| --- | --- |
| `id` | Bắt buộc, không trùng nhau |
| `name` | Bắt buộc |
| `password` | Bắt buộc |
| `wishlist` | Có thể để trống. Mỗi món một dòng, bấm Alt + Enter để xuống dòng trong ô. Dán link được |
| `receiver_ids` | Chỉ điền cho player đặc biệt: các id mà người này được phép tặng, ví dụ `P03, P04` |
| `message` | Có thể để trống. Đôi lời gửi người sẽ tặng quà cho mình, hiện dưới wishlist |

File cũ còn cột `role` vẫn import được, web bỏ qua cột này.

Nên điền vào file mẫu. Các cột trong file mẫu đã ở định dạng Text, nên Excel không tự đổi `1/2` thành ngày hay bỏ số 0 ở đầu.

## Import lại

Admin bấm **Import Excel** ở trang chính. Web so file mới với danh sách đang dùng và liệt kê thay đổi.

- Đổi `name`, `password`, `wishlist`: giữ nguyên kết quả. Người bị đổi password phải đăng nhập lại.
- Thêm hoặc bớt người, đổi `receiver_ids`: phải xóa kết quả cũ và ghép lại. Trò chơi và thứ tự đổi quà cũng bị xóa. Web hỏi trước khi xóa.

Có người chơi quên password thì admin đổi password trong file Excel rồi import lại.

## Dữ liệu và bảo mật

- Dữ liệu nằm trong bảng `app_state` trên Supabase. Ai vào được project thì xem được kết quả ghép cặp và ma trận.
- Web nằm trên Internet và không giới hạn số lần đăng nhập sai, nên đặt password khó đoán.
- Không đưa file Excel, `.env` hay danh sách người chơi lên repo. Không dán secret key vào code.
- Project Supabase gói Free bị tạm dừng khi khoảng 1 tuần không dùng. Vào Supabase bấm khôi phục.
- Xoá hết làm lại: chạy trong SQL Editor `update public.app_state set data = '{}'::jsonb, version = version + 1 where id = 1;`

Chạy test:

```
npm test
```
