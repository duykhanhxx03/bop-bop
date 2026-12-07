# Bop!Bop! — bản Cocos Creator 3.8.8

Bản làm lại của Bop!Bop! (C++/SDL2, ở [../BopBopCpp](../BopBopCpp/)) trên Cocos Creator 3.8.8, viết bằng TypeScript.
Chạy trên web (desktop và mobile) và build được Android/iOS.

## Chạy và build

Cần [Falcon Cocos CLI](https://github.com/duykhanhxx03/falcon-cocos-cli) (hoặc mở thư mục này bằng Cocos Creator 3.8.8).

```bash
# Chạy trong trình duyệt, không cần build: http://127.0.0.1:7456/preview
cocos preview --project ./BopBopCocos

# Build web
cocos build --project ./BopBopCocos --platform web-mobile

# Test phần logic (không cần engine)
cd BopBopCocos && npx -y tsx --test tests/core.test.ts tests/variety.test.ts
```

## Điều khiển

| Hành động | Bàn phím | Cảm ứng / chuột |
|---|---|---|
| Nhảy (giữ lâu nhảy cao hơn) | SPACE, ↑, W | Chạm màn hình |
| Nhảy lần hai trên không (một lần mỗi lượt bay; giẫm trúng vật cản thì được lại) | SPACE, ↑, W | Chạm màn hình |
| Lao xuống khi đang bay (lao trúng bất kỳ vật cản nào thì giẫm bẹp và nảy lên) | ↓, S | Nút ↓ ở góc dưới trái (mobile), hoặc vuốt xuống |
| Tạm dừng / tiếp tục | ESC, P | Nút pause |
| Toàn màn hình (mobile) | | Nút bốn góc cạnh các nút HUD |
| Chọn nhanh (bắt đầu, chơi lại, tiếp tục) | SPACE, ENTER | |

## Cấu trúc code

```
assets/
  scenes/main.scene        Canvas + node "Game" gắn GameRoot
  resources/               ảnh, âm thanh, font (nạp khi chạy)
  scripts/
    GameRoot.ts            điểm vào: nạp asset, dựng game, gọi tick mỗi frame
    core/                  logic thuần, không phụ thuộc engine (test được bằng Node)
      GameConfig.ts        mọi thông số gameplay: vật lý, tốc độ, nhịp vật cản, điểm
      Catalog.ts           dữ liệu vật cản, coin, gem, hitbox (port từ bản C++)
      Player.ts            vật lý và trạng thái của rái cá
      Director.ts          kịch bản: màn mở đầu, level chủ đề -> cảnh -> từng nhịp vật cản/coin
      Entity.ts            vật cản/coin trên đường và các trò khăm của chúng
      World.ts             một lượt chơi: tốc độ, va chạm, giẫm, suýt chết, biến thể thế giới, điểm, sự kiện
      Bag.ts               túi xáo: chia hết mọi thứ một lượt rồi mới lặp lại
      Geometry.ts, Random.ts
    game/
      GameController.ts    máy trạng thái: Home, Playing, Paused, Countdown, GameOver + chồng overlay
      Viewport.ts          khớp vùng nhìn với tỉ lệ màn hình, báo lại khi cửa sổ đổi cỡ
      WorldView.ts         vẽ World: parallax, otter, vật cản (có pool), màu trời, dấu hiệu của trò khăm,
                           lật gương / lộn ngược, sương mù, bóng đổ, vệt mờ, rung và zoom camera
      Lens.ts              ống kính: vẽ thế giới vào texture rồi bẻ cong bằng shader resources/effects/lens
      Fx.ts                texture hiệu ứng vẽ bằng code và hệ hạt (bụi, tia lửa, vệt gió)
      Banter.ts            lời thoại: chữ bật ra khi có trò khăm, câu đầu lượt, câu chọc ở màn thua
      Assets.ts            nạp asset, cắt SpriteFrame từ sprite sheet
      NodeKit.ts           hàm dựng node theo toạ độ game
    ui/                    Hud, các màn hình menu, nút sprite-sheet, thanh âm lượng
    services/              âm thanh, input, lưu dữ liệu (localStorage)
tests/core.test.ts         test vật lý, đường cong tốc độ, kịch bản, các trò khăm đầu, và bot chứng minh mọi cảnh đều qua được
tests/variety.test.ts      test màn mở đầu và chủ đề theo lượt, túi xáo, các trò khăm mới, giẫm, suýt chết, mặt trăng
tests/bot.ts               bot dùng chung: mô phỏng trước bằng chính vật lý của game
```

Logic dùng toạ độ như bản SDL (gốc trên-trái, y hướng xuống, mặt đất ở y = 650) nên mọi hitbox và
vị trí cũ dùng lại nguyên vẹn; chỉ tầng hiển thị đổi sang toạ độ Cocos. UI được dựng bằng code
từ `GameRoot`, scene chỉ chứa Canvas và node gắn script.

## Màn hình: chỉ landscape, mọi tỉ lệ

Game chỉ chơi ngang. Vùng nhìn lấy đúng tỉ lệ của màn hình thay vì cố định 16:9 (`Viewport.ts`),
nên không có viền đen trên màn ngang nào:

- **Màn rộng hơn 16:9** (21:9, điện thoại nằm ngang...): chiều cao giữ 720, chiều rộng nới ra. Người
  chơi nhìn xa hơn về phía trước; vật cản sinh ra ngay ngoài mép phải dù màn rộng bao nhiêu, và rái cá
  dịch vào trong một chút (20% phần rộng thêm) để không dính sát mép trái.
- **Màn vuông hơn 16:9** (tới 4:3): chiều rộng giữ 1280, phần thêm là trời. Các lớp nền xa được
  phóng to từ đáy lên cho phủ kín; mặt đất, vật cản và rái cá giữ nguyên cỡ.
- **Điện thoại cầm dọc**: engine xoay hình 90 độ, người chơi xoay máy lại. **Cửa sổ máy tính hẹp
  hơn 4:3**: hình 4:3 nằm giữa hai dải đen trên dưới.
- Mỗi lớp parallax là một hàng ô lát, số ô tính theo chiều rộng màn hình. HUD bám các góc, menu
  luôn ở giữa. Đổi cỡ cửa sổ hay xoay máy giữa lúc chơi đều được bố trí lại ngay.

Khi build cho web nên đặt thêm `orientation: landscape` trong tuỳ chọn của `web-mobile`; bản native
(Android/iOS) cần chọn landscape trong cấu hình build của nền tảng đó.

## Gameplay

**Vật lý của cú nhảy** (`PHYSICS` trong `GameConfig.ts`)

- **Chạm là đủ**: một cú chạm nhanh là cú nhảy thật (~227 px, 0.54 giây), qua được mọi vật cản đơn
  và mọi cụm vật cản ở tốc độ chúng xuất hiện. **Giữ** thì bay cao hơn một chút (~243 px) và treo ở
  đỉnh lâu hơn (0.67 giây): dễ canh hơn và ăn được coin trên cao, đổi lại đáp muộn hơn. Cú nhảy
  không thể ngắn hơn nhiều vì rái cá phải ở trên vật cản đủ lâu cho vật cản trôi qua.
- ↓ khi đang bay là cú lao xuống thật: nhận ngay vận tốc rơi, tiếp đất mạnh (rái cá bẹp xuống, màn
  hình rung nhẹ). Đây là cách đáp sớm.
- Bấm nhảy sớm 0.12 giây trước khi chạm đất vẫn được tính (jump buffer).
- **Tempo**: game càng nhanh thì cú nhảy càng gọn về thời gian nhưng giữ nguyên độ cao (cú giữ: 0.67
  giây ở tốc độ đầu, 0.46 giây ở tốc độ tối đa). Nhờ vậy ở tốc độ cao game cần phản xạ nhanh hơn chứ
  không biến thành những cú nhảy dài lê thê.
- Tích phân chính xác: trọng lực đổi theo từng pha (lên, treo, rơi), mỗi bước thời gian được cắt
  đúng tại lúc đổi pha, nên quỹ đạo giống hệt nhau ở 30, 60 hay 240 FPS.
- Va chạm: rái cá văng lên, lộn vòng, nảy trên mặt đất rồi nằm ngửa lại; thế giới phanh dần chứ
  không đứng khựng.

**Tốc độ** (`SPEED`)

- Tốc độ hành trình tiến dần về mức tối đa theo quãng đường: `max - (max - start) * e^(-d / 70000)`,
  từ 560 lên tới 1250 px/s. Tăng nhanh lúc đầu, chậm dần về sau: khoảng 640 px/s sau 15 giây, 880
  sau một phút, 1090 sau hai phút.
- Tốc độ thật bám theo tốc độ hành trình bằng gia tốc (420 px/s²) và phanh (650 px/s²), nên mỗi lần
  kịch bản đổi nhịp đều có đà. Lượt chơi bắt đầu bằng một đoạn lấy đà từ 55% tốc độ.
- Parallax tính theo tỉ lệ của tốc độ thế giới (6%, 13%, 28% cho ba lớp xa), nên nền tăng tốc, phanh
  và dừng cùng với mặt đất.

**Kịch bản** (`Director.ts`)

Một lượt chơi là chuỗi **level**, mỗi level là chuỗi **cảnh** và kết thúc bằng một màn cao trào rồi
một quãng nghỉ:

| Cảnh | Nội dung |
|---|---|
| single, pair, triple | 1, 2 hoặc 3 vật cản liền nhau, nhảy một lần |
| arc | vật cản với vòng cung coin đúng theo quỹ đạo nhảy |
| stairs, rhythm | ba vật cản lớn dần / bốn vật cản cách đều, nhảy theo nhịp |
| beeLow / beeHigh | ong bay thấp (phải nhảy qua) / ong bay cao (đừng nhảy, hoặc nhảy thấp) |
| gemApex, gemBetween | gem ở chỗ phải liều mới lấy được |
| stomp | cây nấm với ba gem trên trời: nhảy thường không tới, giẫm nấm nảy lên mới tới |
| quad | bốn vật cản liền nhau, chỉ có ở level mặt trăng (cú nhảy dài mới qua) |
| coinLine | hàng coin trên mặt đất |
| **BEE SWARM** (cao trào) | một đàn ong cao thấp xen kẽ |
| **RUSH x2** (cao trào) | tốc độ x1.28, điểm quãng đường x2, vật cản dồn dập |
| **BONUS TIME** (nghỉ) | chậm lại 10%, chỉ có coin và gem |

- **Không lượt nào bắt đầu giống lượt trước** (người chơi có thể chết sau 10 giây, nên 10 giây đầu
  phải luôn mới):
  - Level 1 mở bằng một trong 16 **màn mở đầu**, mỗi màn là một trò khác nhau (gem bỏ chạy, ảo ảnh,
    nấm nhảy, mầm cây, banner nói dối, xu bị nguyền, nấm chờ, nấm lao, ong bổ nhào, ong boomerang,
    lệch nhịp, bẫy ảo ảnh, giẫm nấm, thế giới gương, lộn ngược, mặt trăng). Màn mở đầu được chia từ
    một **túi xáo lưu trong localStorage**: chơi đủ 16 lượt mới gặp lại một màn, kể cả khi tắt game
    mở lại, và không bao giờ trùng hai lượt liền nhau.
  - Sau màn mở đầu là 4 cảnh rút ngẫu nhiên từ một nhóm nhẹ, nên cùng màn mở đầu cũng không giống hệt.
  - Lượt đầu tiên trong đời mở bằng màn "thật thà" (không trò nào). Chết ba lượt liền trong vòng 8
    giây thì lượt sau mở bằng quà an ủi ("FINE. FREE COINS.").
  - Từ lượt thứ hai game đếm lượt ("TAKE 7!", "RUN 12. AGAIN."), và nếu lượt trước chết quá nhanh thì
    chọc ("THAT DID NOT COUNT"). Không câu thoại nào lặp hai lần liền.
- Level 2 trở đi là 8 **level chủ đề**, thứ tự đổi mỗi lượt (chủ đề của level 2 cũng chia từ túi
  xáo): *Bee Country*, *The Thicket*, *Trust No One*, *Mirror World*, *Moon Walk*, *Lights Out*,
  *Upside Down*, *Bouncy Castle*. Mỗi chủ đề có nhóm cảnh và cao trào riêng. Hết 8 chủ đề thì cảnh
  rút từ tất cả, thỉnh thoảng kèm một biến thể thế giới, tên level bắt đầu bình phẩm ("STILL HERE?").
- Hiệu ứng của kịch bản (đổi tốc độ, banner, lên level) nằm trên đường ở đúng chỗ nó được viết và
  xảy ra khi rái cá chạy tới đó. Nhờ vậy thế giới chỉ đổi nhịp ở khoảng trống giữa hai cảnh, không
  bao giờ phanh lại khi vật cản cuối của màn rush còn ở trước mặt.
- Khoảng cách giữa các nhịp tính bằng **thời gian** (giây chạy), co lại theo level nhưng không bao
  giờ dưới thời gian một cú nhảy cộng thời gian phản xạ, nên cảnh nào cũng có đường qua. Test cho bot
  chạy 4 phút trên 30 seed, cả trên màn rộng 2600 px, và một bot **chỉ chạm, không bao giờ giữ**.
- Màu trời đổi theo level (ngày, chiều, hoàng hôn, đêm, bình minh), ngả đỏ khi rush và vàng khi bonus.

**Trò khăm** (`Entity.ts`, `Banter.ts`)

Bên cạnh độ khó thuần tuý, game hay chơi khăm. Mỗi trò trông giống một thứ vô hại đã gặp trước đó,
và có một dấu hiệu riêng: lần đầu bị lừa, từ lần sau là kỹ năng đọc dấu hiệu.

| Trò | Dấu hiệu | Nó làm gì | Cách qua |
|---|---|---|---|
| Nấm nhảy | mặt xanh, nhún nhảy tại chỗ | tới gần thì nhảy vọt qua đầu rái cá | cứ chạy; nhảy theo thói quen là đụng nó trên không |
| Ong bổ nhào | mắt và cánh đỏ, to hơn, rung bần bật | bay cao như ong vô hại rồi lao xuống ngang đầu | nhảy (có ít nhất 0.69 giây từ lúc nó bắt đầu lao) |
| Ảo ảnh | mờ, nhấp nháy | không gì cả, chạy xuyên qua được | đừng nhảy: vật cản thật có khi nằm đúng chỗ đáp |
| Gem biết chạy | nảy tưng tưng | bỏ chạy 1.3 giây rồi mới chịu đứng lại | cứ chạy tiếp, bắt được là +50 |
| Banner nói dối | (không có, phải nhìn cây nấm) | "JUMP!" hoặc "DO NOT JUMP!", sai một nửa số lần | tin cây nấm, đừng tin chữ |
| Lệch nhịp | một trong bốn cây nấm nhún nhảy | bốn nấm đều nhịp, một cây là nấm nhảy | bỏ một nhịp |
| Nấm lao | màu cam, rung như nổ máy | còn 0.95 giây thì lao tới, nhanh gấp 1.7 | nhảy sớm (còn 0.52 giây để phản xạ) |
| Nấm chờ | màu xanh lá, gật gù | còn 0.62 giây thì đứng lại 0.42 giây rồi mới đi tiếp | chờ nó; nhảy theo nhịp cũ là đáp ngay trước mặt nó |
| Mầm cây | một túm lá bẹp dưới cỏ | bật thành cây ăn thịt khi còn 0.6 giây | nhảy như cây thường (nó là cây từ đầu) |
| Xu bị nguyền | xu tối màu, giật giật | một xu trong hàng là vật cản | nhảy qua nó, chịu mất vài xu |
| Ong boomerang | màu xanh lá | bay qua trên đầu, quay đầu sau lưng 0.8 giây rồi bay ngược lại ngang người | nhảy khi nó quay lại |

- Trò khăm chỉ phụ thuộc vị trí và tốc độ thế giới, không phụ thuộc người chơi làm gì, nên đọc được
  và học được. Test kiểm tra từng trò theo cả hai chiều: nhảy theo thói quen thì dính (100% số cú
  nhảy vốn qua được cây nấm thường đều đụng nấm nhảy), còn ai biết luật thì luôn có đường qua.
- Trò nào cũng qua được chỉ bằng một cú chạm. Test đo cửa sổ bấm của từng trò ở mọi tốc độ: nấm lao,
  nấm chờ, xu bị nguyền và ong boomerang đều từ 190 ms trở lên; mầm cây bằng đúng cây thường.
- Khi có trò khăm, một chữ bật ra ("BOING!", "NOPE!", "FAKE! LOL", "PEEKABOO!", "CHARGE!"...) kèm
  tiếng. Màn thua có một câu chọc tuỳ theo thứ vừa đâm phải; câu về trò khăm nhắc luôn dấu hiệu
  ("THE BLUE ONES JUMP", "ORANGE ONES CHARGE", "DARK COINS BITE"), nên thua trò nào là học trò đó.
- Tiếng động của trò khăm (lò xo, còi trượt, hai tiếng bíp, wah-wah, động cơ, nút chai, tiếng bẹp,
  tiếng bẻ cong không gian, tiếng suýt chết) được tổng hợp bằng script, không dùng bản ghi của bên
  thứ ba. Hình ảnh dùng lại sprite gốc, đổi màu và chuyển động bằng code.

**Mạng và vật phẩm** (`World.ts`, số liệu ở `LIVES` và `POWERS` trong `GameConfig.ts`)

- **3 mạng** mỗi lượt. Trúng vật cản thì mất một mạng, thế giới chậm lại một nhịp và rái cá nhấp nháy,
  không thể bị thương trong 1,6 giây. Hết mạng mới game over.
- Vật phẩm nằm trên đường, chạy qua là nhặt; mỗi level có một cái, ở khoảng giữa level (chừng 2 cái
  mỗi phút). Tỉ lệ ra ở `POWERS.weights`: nam châm 4, x2 3, sao 1,5, tim 1,5 khi thiếu một mạng và 4
  khi chỉ còn một mạng; không ra cùng một loại hai lần liền. `npx tsx tests/balance.ts` đo lại tỉ lệ
  này và độ dài lượt chơi bằng một bot hay mắc lỗi:

| Vật phẩm | Tác dụng |
|---|---|
| Sao | 5 giây bất tử, tia sét quanh người: đụng vật cản nào là đè bẹp vật cản đó, +5 |
| Nam châm | 9 giây: xu và gem trong bán kính 380 px tự bay về (gem chạy trốn thì không) |
| x2 | 10 giây: mọi điểm nhân đôi (cộng dồn với rush) |
| Tim | +1 mạng; chỉ xuất hiện khi đang thiếu mạng |

- HUD hiện tim và số giây còn lại của từng vật phẩm. Test chạy bot với 1 mạng, nên mọi lượt vẫn qua
  được mà không cần trúng đòn nào.

**Giẫm, suýt chết** (`World.ts`)

- **Giẫm**: lao xuống (↓ / vuốt xuống) trúng bất kỳ vật cản nào (nấm, cây, ong) *từ trên xuống* thì nó bẹp dí,
  rái cá nảy lên cao hơn cú nhảy thường (x1.15) và được +15. Giẫm tiếp con khác trước khi chạm đất là
  combo: +30, +45... Xu bị nguyền vẫn bị nguyền, và đâm ngang hông vật cản vẫn
  chết. Ba gem trên trời ở cảnh `stomp` chỉ lấy được bằng cú nảy này.
- **Suýt chết**: nhảy qua vật cản sát nút (cách dưới 14 px) được "CLOSE! +5", trả khi vật cản đã ở
  sau lưng, nên đâm vào thì không có gì.
- Cả hai đều là phần thưởng thêm: chỉ chạm để nhảy vẫn đi hết game.

**Biến thể thế giới** (`MODS`, `WorldView.ts`)

| Biến thể | Nó đổi gì |
|---|---|
| MIRROR WORLD | cả màn chơi lật gương: rái cá chạy từ phải sang trái |
| UPSIDE DOWN | cả màn chơi lộn ngược: mặt đất ở trên đầu |
| MOON WALK | trọng lực 60%, lực nhảy 80%: cú nhảy dài hơn 30% về thời gian, cao gần như cũ |
| LIGHTS OUT | bóng tối phủ phía trước, chỉ thấy khoảng 1 giây đường (tối thiểu 700 px) |

- Gương và lộn ngược luôn được báo trước 1,3 giây (`MODS.turnWarning`), cả lúc lật lẫn lúc trả lại:
  một tiếng tick, dòng "FLIP INCOMING..." và màn chơi nhún ba lần theo chiều sắp lật.
- Gương và lộn ngược chỉ là hình ảnh (HUD giữ nguyên), luật chơi không đổi; mặt trăng đổi vật lý
  thật nên kịch bản tính lại khoảng cách và quỹ đạo coin theo cú nhảy mặt trăng, và trọng lực chỉ
  đổi khi rái cá đang ở trên mặt đất. Trong bóng tối mọi dấu hiệu của trò khăm vẫn hiện ra kịp
  (trò sớm nhất bắt đầu khi còn 0.95 giây).

**Ống kính và chuyển động** (`Lens.ts`, `effects/lens.effect`, `Fx.ts`)

- Thế giới được một camera thứ hai vẽ vào texture rồi hiện qua một shader "ống kính" (HUD và menu
  không đi qua nó). Ống kính **phồng nhẹ** khi game nhanh và phồng hơn khi rush, **co lại** khi đâm
  vật cản, **xoắn** rồi tự gỡ khi thế giới đổi luật, **gợn sóng lan** từ chỗ giẫm, chỗ đáp sau cú lao
  và chỗ va chạm, **dập dềnh** trên mặt trăng, tách màu rất nhẹ ở rìa khi rush. Mọi biến dạng tắt dần
  về 0 ở mép màn hình nên không bao giờ lộ phần ngoài khung.
- Shader cũng chỉnh màu toàn cảnh cho dịu mắt: giảm bão hoà còn 86%, sáng 96%, tối nhẹ bốn góc; nền
  được vẽ tối hơn 10% so với những thứ phải nhìn để chơi. Sau cú đâm, màu rút dần. Không có chớp sáng
  toàn màn hình. Nếu shader không nạp được, game vẫn chạy bình thường không có ống kính.
- Hạt và ánh sáng (vẽ bằng code, không cần ảnh): bụi dưới chân khi chạy, nhảy, đáp; tia lửa khi nhặt
  xu, giẫm, va chạm; hào quang nhẹ quanh xu và gem; bóng đổ dưới rái cá và vật cản, nhỏ dần theo độ
  cao; vệt mờ sau rái cá khi lao và khi rush; vài con đom đóm, rõ hơn khi trời tối; đèn quanh rái cá
  trong bóng tối.
- Chuyển động mượt: vị trí không còn làm tròn theo pixel (các lớp nền xa lướt đều thay vì nhảy từng
  pixel), độ nghiêng của rái cá chuyển dần thay vì đổi tức thì, xu và ong bồng bềnh, camera rung theo
  sóng tắt dần và zoom nhẹ khi va chạm, điểm số chạy dần lên và nảy khi tia sáng của xu bay tới.
- Va chạm dừng hình một nhịp rất ngắn (0.045 giây khi giẫm, 0.09 giây khi đâm) rồi chạy chậm 30% và
  hồi lại trong nửa giây.

**Khác**

- Điểm gộp một số: 1 điểm mỗi 150 px, coin +10, gem +20, gem biết chạy +50, giẫm +15 x combo, suýt
  chết +5, hiện tại chỗ. Sao ở màn thua: 200 / 500 / 1000 điểm.
- Chạy theo thời gian thực (px/giây) thay vì theo frame như bản C++.
- Cảm ứng cho mobile (chạm để nhảy, vuốt xuống để lao), tự tạm dừng khi chuyển tab/ẩn app.
- Âm lượng nhạc/hiệu ứng, điểm cao, số lượt đã chơi và các túi xáo lưu trong localStorage ngay khi đổi. Trên web không có nút Exit
  ở màn hình chính vì tab không tự đóng được; Exit trong menu pause đưa về màn hình chính.
- Nhạc nền chuyển từ WAV 17 MB sang MP3 128 kbps (~1.6 MB).
