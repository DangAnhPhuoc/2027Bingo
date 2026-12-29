# Exchange Gift

Web đổi quà ngày Tết cho một nhóm chơi.

**Vào chơi:** https://danganhphuoc.github.io/2027Bingo/

Web gồm 2 phần:

1. **Random người nhận quà**: biết mình tặng quà cho ai và xem wishlist của người đó.
2. **Trò chơi "Ai ăn nhiều món hơn?"**: giống bingo, dùng để xếp thứ tự đổi quà.

## Dành cho người chơi

### Xem mình tặng quà cho ai

1. Mở web, chọn tên, nhập password (admin cấp), bấm **Đăng nhập**.
2. Bấm **Random**. Chỉ random một lần, kết quả được giữ cho các lần đăng nhập sau.
3. Xem wishlist của người nhận và chuẩn bị quà.

### Chơi "Ai ăn nhiều món hơn?"

Trò chơi hiện ra khi admin bấm **Bắt đầu trò chơi**.

1. **Xếp ma trận:** xếp 25 món (trong 100 món) vào bảng 5x5. Tự chọn hoặc bấm **Random 25 món**, rồi bấm **Xác nhận ma trận**. Còn sửa được cho tới khi admin random thứ tự.
2. **Chờ thứ tự:** admin random thứ tự chọn món. Ai chưa xác nhận ma trận thì không được chơi ván này và đổi quà sau cùng.
3. **Ăn món:** tới lượt mình thì chọn 1 món chưa ai ăn, trong ma trận hoặc trong danh sách. Mỗi lượt 60 giây, hết giờ thì máy chọn giúp một món trong ma trận của bạn.
4. **Món đã ăn được tính cho tất cả:** ai có món đó trong ma trận cũng được đánh dấu.
5. **Thắng:** đủ 1 hàng ngang, dọc hoặc chéo. Người đã thắng không chọn món nữa.
6. **Xếp hạng:** thắng cùng lúc thì đồng hạng (ví dụ 1, 1, 3). Ván dừng khi còn nhiều nhất 1 người chưa thắng, người đó xếp cuối.

**Hạng càng cao thì được đổi quà càng sớm.**

## Dành cho Admin

Admin chỉ quản lý, không đổi quà và không chơi. Admin muốn chơi thì thêm tên mình vào file Excel như một người chơi.

1. Chọn **Admin**, nhập password, bấm **Đăng nhập**.
2. Bấm **Tải file mẫu**, điền danh sách người chơi:

   | Cột | Cách điền |
   | --- | --- |
   | `id` | Bắt buộc, không trùng nhau |
   | `name` | Bắt buộc |
   | `password` | Bắt buộc |
   | `wishlist` | Có thể để trống, mỗi món một dòng |
   | `receiver_ids` | Thường để trống. Chỉ điền khi người này chỉ được tặng một số id |
   | `đôi lời` | Có thể để trống. Đôi lời gửi người sẽ tặng quà cho mình, hiện dưới wishlist. Tên cột `message` cũng được |

3. Bấm **Import Excel**, chọn file, rồi **Xác nhận**.
4. Bấm **Ghép cặp**, rồi báo mọi người vào random.
5. Bấm **Bắt đầu trò chơi**. Khi có ít nhất 2 người xác nhận ma trận thì bấm **Random thứ tự chọn món**, sau đó **Bắt đầu ăn**.
6. Trong ván có thể **Tạm dừng** / **Tiếp tục**. Chơi xong, **Danh sách tặng - nhận** xếp theo lượt đổi quà.

   Muốn chơi lại từ đầu giữa ván thì bấm **Bắt đầu lại**. Mọi người xếp ma trận lại, kết quả ghép cặp vẫn giữ nguyên.

   Muốn ẩn trò chơi khỏi mọi người thì bấm **Đóng trò chơi**. Trò chơi chỉ hiện lại khi bạn bấm **Bắt đầu trò chơi**.

Lưu ý:

- Muốn thêm hoặc bớt người thì sửa file Excel rồi import lại, file mới thay cả danh sách. Việc này xóa kết quả ghép cặp và trò chơi, web hỏi trước khi xóa.
- Đổi password Admin bằng nút **Đổi password Admin** ở trang chính.
- Web có nhạc nền và âm thanh, bấm nút loa ở góc trên để tắt hoặc bật.
- Không đưa file Excel lên GitHub.

## Cài đặt và sửa code

Xem [exchange-gift-github/README.md](exchange-gift-github/README.md).
