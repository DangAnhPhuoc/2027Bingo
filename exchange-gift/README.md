# Exchange Gift

Web đổi quà cho một nhóm chơi. Mỗi người đăng nhập, bấm Random để biết mình tặng quà cho ai và xem wishlist của người đó. Những lần sau đăng nhập hoặc tải lại trang, bao lì xì tự mở lại rồi hiện đúng người đó, không random lại. Sau đó cả nhóm chơi "Ai ăn nhiều món hơn?" để xếp thứ tự đổi quà.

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

Lần đầu, Admin dùng password trong file `.env`. Muốn đổi thì đăng nhập Admin rồi bấm **Đổi password Admin** ở trang chính. Password mới cần ít nhất 8 ký tự. Đổi xong, password trong `.env` không đăng nhập được nữa và các máy khác đang đăng nhập Admin bị đăng xuất.

Quên password thì sửa `ADMIN_PASSWORD` trong `.env` thành một password **khác với password đang ghi ở đó** rồi chạy lại web. Danh sách và kết quả vẫn còn.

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
6. Mỗi khi có người ăn, dải ngay dưới tiêu đề báo ai vừa ăn món gì, món đó có trong ma trận của mình hay không và ai vừa thắng. Hết giờ thì dải ghi rõ là máy chọn. Khung **Các món đã ăn** hiện 5 món gần nhất, bấm **Xem tất cả** để xem hết.
7. Hạng là lượt đổi quà. **Danh sách tặng - nhận** của admin xếp theo lượt này.

Admin tạm dừng được giữa ván. Muốn bỏ ván đang chơi thì bấm **Bắt đầu lại trò chơi**: ma trận, thứ tự chọn món và hạng của ván đó bị xóa, mọi người xếp ma trận lại từ đầu. Kết quả ghép cặp vẫn giữ nguyên.

Chơi xong, bấm **Chơi ván mới** thì bảng xếp hạng cũ bị xóa, thứ tự đổi quà tính theo ván mới.

Máy chủ khởi động lại giữa ván thì ván chơi tự tạm dừng. Mọi người đăng nhập lại, admin bấm **Tiếp tục**.

Danh sách 100 món nằm trong `public/dishes.js`. Ma trận lưu món theo vị trí trong danh sách, nên chỉ sửa file này khi không có ván nào đang chơi. Danh sách phải có đúng 100 món, tên không trùng nhau.

## Nhạc và âm thanh

Đăng nhập xong, web phát nhạc nền. Web cũng có tiếng khi xáo bao lì xì, mở bao, đến lượt mình chọn món và có người thắng. Bấm nút loa ở góc trên để tắt hoặc bật tất cả. Mỗi máy nhớ lựa chọn của máy đó.

- Trình duyệt thường chặn tiếng cho đến khi người dùng bấm vào trang. Tải lại trang mà chưa có nhạc thì bấm vào chỗ bất kỳ, hoặc bấm nút loa.
- Nhạc nền dừng khi chuyển sang tab khác. Tiếng báo đến lượt và giai điệu thắng cuộc vẫn phát.
- Cả nhóm ngồi chung phòng thì nên bật nhạc ở một máy, các máy còn lại tắt.

Nhạc được viết bằng nốt trong `public/music.js`, không dùng file nhạc nào. Muốn đổi giai điệu thì sửa nốt trong file này.

## File Excel

Web đọc sheet đầu tiên. Dòng đầu là tên cột. Ai có trong file cũng là người chơi, không điền Admin vào đây.

| Cột | Cách điền |
| --- | --- |
| `id` | Bắt buộc, không trùng nhau |
| `name` | Bắt buộc |
| `password` | Bắt buộc |
| `wishlist` | Có thể để trống. Mỗi món một dòng, bấm Alt + Enter để xuống dòng trong ô. Dán link được |
| `đôi lời` | Có thể để trống hoặc bỏ cả cột. Lời nhắn của người này, hiện dưới wishlist cho người sẽ tặng quà cho họ |
| `receiver_ids` | Chỉ điền cho player đặc biệt: các id mà người này được phép tặng, ví dụ `P03, P04` |

File cũ còn cột `role` vẫn import được, web bỏ qua cột này.

Nên điền vào file mẫu, lấy bằng nút **Tải file mẫu** ở trang chính của Admin. Các cột trong file mẫu đã ở định dạng Text, nên Excel không tự đổi `1/2` thành ngày hay bỏ số 0 ở đầu.

## Import lại

Admin bấm **Import Excel** ở trang chính. Web so file mới với danh sách đang dùng và liệt kê thay đổi.

- Đổi `name`, `password`, `wishlist`, `đôi lời`: giữ nguyên kết quả. Người bị đổi password phải đăng nhập lại.
- Thêm hoặc bớt người, đổi `receiver_ids`: phải xóa kết quả cũ và ghép lại. Trò chơi và thứ tự đổi quà cũng bị xóa. Web hỏi trước khi xóa.

Có người chơi quên password thì admin đổi password trong file Excel rồi import lại.

## Dữ liệu và bảo mật

- Danh sách, kết quả và ván chơi nằm trong `data/state.json`. Sao lưu file này nếu cần. Xóa thư mục `data` rồi chạy lại web là quay về lúc chưa có danh sách.
- `.gitignore` đã loại `data/`, `.env` và mọi file Excel. Không dùng `git add -f` với các file này.
- Password của người chơi chỉ lưu ở dạng băm. Web không giữ file Excel.
- Password của Admin nằm ở dạng chữ thường trong `.env`. Ai mở được file này thì đăng nhập Admin được, trừ khi Admin đã đổi password trên web. Password đổi trên web chỉ lưu ở dạng băm trong `data/state.json`.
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
