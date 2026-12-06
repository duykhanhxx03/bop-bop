# Bop!Bop!

Game chạy vô tận: điều khiển chú rái cá Bop vượt qua nấm, cây, ong và những trò khăm của khu rừng.

**Chơi ngay trên trình duyệt: https://duykhanhxx03.github.io/bop-bop/**

## Điều khiển

| Hành động | Bàn phím | Cảm ứng / chuột |
|---|---|---|
| Nhảy (giữ lâu nhảy cao hơn) | SPACE, ↑, W | Chạm màn hình |
| Lao xuống khi đang bay; lao trúng vật cản từ trên thì giẫm bẹp và nảy lên | ↓, S | Chạm lần nữa khi đang bay, hoặc vuốt xuống |
| Tạm dừng / tiếp tục | ESC, P | Nút pause |

## Hai phiên bản trong repo

| Thư mục | Nội dung |
|---|---|
| [BopBopCocos/](BopBopCocos/) | Bản làm lại bằng Cocos Creator 3.8.8 (TypeScript), chạy trên web và mobile. Đây là bản đang chạy ở link trên. Cách chạy, build và mô tả gameplay nằm trong [README của nó](BopBopCocos/README.md). |
| [BopBopCpp/](BopBopCpp/) | Bản gốc viết bằng C++ và SDL2 (Visual Studio). Xem [README của nó](BopBopCpp/README.md). |

Bản web được đẩy lên nhánh `gh-pages` từ kết quả build `web-mobile` của `BopBopCocos`.
