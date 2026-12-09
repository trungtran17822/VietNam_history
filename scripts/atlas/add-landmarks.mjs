// CS-06B: adds curated landmarks to frontend/src/content/atlas/landmarks.json (idempotent: an id already
// present is skipped). Each entry is hand-written (name, kind, era, summary); this script fills in the rest
// from Wikidata and the atlas topo:
//   coords      from Wikidata P625, unless the entry gives coords + coordsFrom (a place Wikidata lacks)
//   provinceId  the 2025 unit whose polygon contains the point (coastal points: nearest within 10 km)
//   sources     Wikidata (CC0) and the Vietnamese Wikipedia article used to check the summary (CC BY-SA 4.0)
//   verifiedImage  false: the photo set is fetched from Wikidata/Commons, not yet checked by a person
// Usage: node scripts/atlas/add-landmarks.mjs   (needs network for Wikidata; run build-boundaries first)
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { feature } from 'topojson-client';
import { CONTENT, inGeometry, kmToGeometry, wikidata } from './lib.mjs';

const COAST_KM = 10;
const path = join(CONTENT, 'landmarks.json');
const topo = JSON.parse(await readFile(join(CONTENT, 'provinces.topo.json'), 'utf8'));
const provinces = feature(topo, topo.objects.provinces).features;

// Hand-written entries. `coords` + `coordsFrom` only where Wikidata has no P625 (checked by hand).
const NEW = [
  { id: 'nha-tu-son-la', name: 'Nhà tù Sơn La', kind: 'di-tich', qid: 'Q10800919', era: 'Thời Pháp thuộc', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Nhà tù do thực dân Pháp xây dựng tại trung tâm thành phố Sơn La để giam giữ những người làm cách mạng Việt Nam, qua ba lần mở rộng. Nay là Di tích lịch sử quốc gia đặc biệt, điểm tham quan giàu ý nghĩa.' },
  { id: 'deo-o-quy-ho', name: 'Đèo Ô Quý Hồ', kind: 'danh-thang', qid: 'Q10840552', era: 'Thời hiện đại',
    summary: 'Con đèo trên quốc lộ 4D ở vùng giáp ranh Lào Cai và Lai Châu, cắt ngang dãy Hoàng Liên Sơn. Được xếp vào một trong tứ đại đỉnh đèo của miền Bắc, nổi tiếng với cảnh núi non hùng vĩ.' },
  { id: 'nga-ba-dong-loc', name: 'Ngã ba Đồng Lộc', kind: 'chien-truong', qid: 'Q8079962', era: '1968', heritageYear: 'Di tích Quốc gia đặc biệt',
    coords: [18.4022035, 105.7395203], coordsFrom: 'nominatim',
    coordsNote: 'Toạ độ theo OpenStreetMap (Nominatim); Wikidata chưa có toạ độ cho ngã ba này.',
    summary: 'Ngã ba giao thông trên đường Trường Sơn – Hồ Chí Minh tại huyện Can Lộc, Hà Tĩnh, trọng điểm đánh phá ác liệt thời chống Mỹ. Nơi đây gắn với sự hy sinh của 10 nữ thanh niên xung phong ngày 24-7-1968.' },
  { id: 'van-thanh-mieu-vinh-long', name: 'Văn Thánh Miếu Vĩnh Long', kind: 'di-tich', qid: 'Q10833433', era: 'Thế kỷ XIX', heritageYear: 'Di tích lịch sử văn hóa quốc gia',
    coords: [10.2428918, 105.9846095], coordsFrom: 'nominatim',
    coordsNote: 'Toạ độ theo OpenStreetMap (Nominatim); Wikidata chưa có toạ độ.',
    summary: 'Một trong ba Văn Thánh miếu của vùng đất Nam Bộ có từ thế kỷ XIX, cùng Văn miếu Trấn Biên và Văn Thánh miếu Gia Định, xây dựng nhằm đề cao Nho giáo. Nay là di tích lịch sử văn hóa quốc gia.' },
  { id: 'chua-huong-tich', name: 'Chùa Hương Tích', kind: 'di-tich', qid: 'Q10748432', era: 'Cổ đại',
    summary: 'Ngôi chùa trên đỉnh Hương Tích thuộc dãy Hồng Lĩnh, huyện Can Lộc, Hà Tĩnh, ở độ cao 650 m so với mực nước biển, thờ Quan Âm Bồ Tát. Lễ chính của chùa diễn ra vào ngày 18 tháng 2 âm lịch.' },
  { id: 'chua-bai-dinh', name: 'Chùa Bái Đính', kind: 'di-tich', qid: 'Q3360468', era: 'Thời Lý – nay',
    summary: 'Quần thể chùa lớn tại Ninh Bình, gồm chùa cổ từ thời Lý và chùa mới xây từ năm 2003. Nơi thờ Phật Thích Ca, có tượng Phật bằng đồng lớn, là trung tâm Phật giáo thu hút đông đảo du khách.' },
  { id: 'lang-bac', name: 'Lăng Chủ tịch Hồ Chí Minh', kind: 'di-tich', qid: 'Q874234', era: '1975', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Lăng Chủ tịch Hồ Chí Minh tại quảng trường Ba Đình, Hà Nội, khánh thành năm 1975, nơi lưu giữ thi hài Chủ tịch Hồ Chí Minh. Công trình kiến trúc trang nghiêm, biểu tượng lòng tôn kính của nhân dân.' },
  { id: 'lang-minh-mang', name: 'Lăng Minh Mạng', kind: 'di-tich', qid: 'Q7481070', era: '1840 – 1843',
    summary: 'Lăng vua Minh Mạng tại huyện Hương Thủy, Huế, xây từ 1840 đến 1843. Công trình kiến trúc lăng tẩm lớn và cân đối bậc nhất của triều Nguyễn, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'lang-tu-duc', name: 'Lăng Tự Đức', kind: 'di-tich', qid: 'Q7481171', era: '1864 – 1867',
    summary: 'Lăng vua Tự Đức tại huyện Hương Thủy, Huế, xây từ 1864 đến 1867. Khu lăng tẩm thơ mộng với hồ, đảo và rừng thông, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'lang-gia-long', name: 'Lăng Gia Long', kind: 'di-tich', qid: 'Q7818615', era: '1814 – 1820',
    summary: 'Lăng vua Gia Long tại huyện Hương Trà, Huế, xây từ 1814 đến 1820. Khu lăng tẩm rộng lớn, hài hòa với thiên nhiên, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'lang-khai-dinh', name: 'Lăng Khải Định', kind: 'di-tich', qid: 'Q7818621', era: '1920 – 1931',
    summary: 'Lăng vua Khải Định tại huyện Hương Thủy, Huế, xây từ 1920 đến 1931. Công trình kết hợp kiến trúc truyền thống và hiện đại, nổi tiếng với nghệ thuật khảm sành sứ.' },
  { id: 'lang-dong-khanh', name: 'Lăng Đồng Khánh', kind: 'di-tich', qid: 'Q10788196', era: 'Thế kỷ XIX',
    summary: 'Lăng vua Đồng Khánh tại huyện Hương Thủy, Huế, xây dựng cuối thế kỷ XIX. Khu lăng tẩm mang kiến trúc truyền thống triều Nguyễn, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'lang-duc-duc', name: 'Lăng Dục Đức', kind: 'di-tich', qid: 'Q10788178', era: 'Thế kỷ XIX',
    summary: 'Lăng vua Dục Đức tại huyện Hương Thủy, Huế, xây dựng cuối thế kỷ XIX. Khu lăng tẩm đơn giản, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'lang-thieu-tri', name: 'Lăng Thiệu Trị', kind: 'di-tich', qid: 'Q16511573', era: 'Thế kỷ XIX',
    summary: 'Lăng vua Thiệu Trị tại huyện Hương Thủy, Huế, xây dựng giữa thế kỷ XIX. Khu lăng tẩm cân đối, thuộc quần thể Di sản Cố đô Huế.' },
  { id: 'cat-ba', name: 'Đảo Cát Bà', kind: 'danh-thang', qid: 'Q993402', era: 'Thời hiện đại',
    summary: 'Đảo lớn nhất vịnh Bắc Bộ thuộc Hải Phòng, có vườn quốc gia Cát Bà với nhiều loài quý hiếm. Năm 2004 UNESCO công nhận quần đảo Cát Bà là khu dự trữ sinh quyển thế giới.' },
  { id: 'vqg-xuan-thuy', name: 'Vườn quốc gia Xuân Thủy', kind: 'danh-thang', qid: 'Q1583627', era: '1989',
    summary: 'Vườn quốc gia đầu tiên của Việt Nam (1989) tại cửa sông Hồng, Nam Định, là vùng đất ngập nước Ramsar quan trọng, nơi trú ngụ của nhiều loài chim nước.' },
  { id: 'ga-da-lat', name: 'Ga Đà Lạt', kind: 'di-tich', qid: 'Q3096348', era: '1932 – 1938',
    summary: 'Nhà ga đường sắt Phan Rang – Đà Lạt xây từ 1932 đến 1938, mang kiến trúc Art Deco với mái hình tam giác nhọn. Nay là điểm tham quan nổi tiếng của thành phố Đà Lạt.' },
  { id: 'bai-da-co-sapa', name: 'Bãi đá cổ Sa Pa', kind: 'di-tich', qid: 'Q4361432', era: 'Cổ đại',
    summary: 'Bãi đá khắc hình cổ xưa tại thung lũng Mường Hoa, Sa Pa, Lào Cai, với hàng trăm phiến đá chạm khắc hình người, đường tròn, ký tự chưa giải mã. Dấu tích văn hóa cổ.' },
  { id: 'hang-con-moong', name: 'Hang Con Moong', kind: 'di-tich', qid: 'Q5157981', era: 'Thời tiền sử', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Hang đá trong vườn quốc gia Cúc Phương, thuộc xã Thành Vinh, Thanh Hóa, có dấu tích cư trú của người tiền sử. Di chỉ khảo cổ quan trọng, được xếp hạng Di tích quốc gia đặc biệt năm 2016.' },
  { id: 'bia-vinh-lang', name: 'Bia Vĩnh Lăng', kind: 'di-tich', qid: 'Q10739843', era: 'Thời Lê sơ',
    summary: 'Bia đá cổ thời Lê sơ đặt ở lăng vua Lê Thái Tổ tại xã Xuân Lam, huyện Thọ Xuân, Thanh Hóa. Bia vừa có giá trị sử liệu, vừa là tác phẩm nghệ thuật trong kho tàng di sản văn hóa Việt Nam.' },
  { id: 'chua-doi-son', name: 'Chùa Đọi Sơn', kind: 'di-tich', qid: 'Q10748470', era: 'Thời Lý', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Chùa cổ từ thời Lý trên đỉnh núi Đọi, phường Tiên Sơn, Ninh Bình. Nơi lưu giữ Bia Sùng Thiện Diên Linh và bộ tượng Kim Cương, đều được công nhận là Bảo vật quốc gia.' },
  { id: 'chua-tay-phuong', name: 'Chùa Tây Phương', kind: 'di-tich', qid: 'Q10748567', era: 'Thời Tây Sơn',
    summary: 'Chùa cổ trên đỉnh đồi Câu Lâu, xã Tây Phương, Hà Nội. Nổi tiếng với bộ tượng Phật bằng gỗ và nghệ thuật điêu khắc độc đáo, là di tích quốc gia đặc biệt.' },
  { id: 'thanh-dien-hai', name: 'Thành Điện Hải', kind: 'di-tich', qid: 'Q3917231', era: '1813', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Pháo đài ven biển do vua Gia Long xây năm 1813 tại Đà Nẵng, từng là nơi chống Pháp năm 1858. Nay là Di tích lịch sử quốc gia đặc biệt.' },
  { id: 'thap-phu-dien', name: 'Tháp Phú Diên', kind: 'di-tich', qid: 'Q10825849', era: 'Thế kỷ VIII',
    summary: 'Tháp Chăm cổ tại xã Phú Vinh, thành phố Huế, có niên đại thế kỷ VIII. Được coi là công trình cổ nhất trong số các tháp Chăm còn tồn tại dọc miền Trung Việt Nam.' },
  { id: 'dan-nam-giao', name: 'Đàn Nam Giao', kind: 'di-tich', qid: 'Q10840433', era: 'Triều Nguyễn',
    summary: 'Nơi các vua nhà Nguyễn tổ chức lễ tế trời đất vào mùa xuân hằng năm, tại phường Thuận Hóa, thành phố Huế. Là đàn Nam Giao duy nhất còn hiện hữu ở Việt Nam.' },
  { id: 'van-mieu-hue', name: 'Văn miếu Huế', kind: 'di-tich', qid: 'Q10833485', era: '1808',
    summary: 'Văn miếu triều Nguyễn tại Huế, xây năm 1808 dưới triều vua Gia Long, bên bờ sông Hương. Nơi thờ Khổng Tử và dựng bia tiến sĩ ghi danh các nhà khoa bảng triều Nguyễn.' },
  { id: 'thap-vinh-hung', name: 'Tháp Vĩnh Hưng', kind: 'di-tich', qid: 'Q109438230', era: 'Văn hóa Óc Eo',
    summary: 'Di tích tháp tại xã Châu Thới, tỉnh Cà Mau, thuộc nền văn hóa Óc Eo còn sót lại tại Nam Bộ Việt Nam. Dấu tích kiến trúc tôn giáo cổ của vùng đất phương Nam.' },
  { id: 'thanh-dia-cat-tien', name: 'Thánh địa Cát Tiên', kind: 'di-tich', qid: 'Q3485391', era: 'Thế kỷ VII – IX',
    summary: 'Quần thể di chỉ khảo cổ phát hiện năm 1985 tại huyện Cát Tiên, Lâm Đồng, trải dọc hệ thống sông Đạ Đường và sông Đồng Nai. Dấu tích văn hóa Chăm cổ với đền tháp, mộ táng và tượng linga-yoni.' },
  { id: 'indrapura', name: 'Indrapura', kind: 'di-tich', qid: 'Q3798365', era: '875 – 982',
    summary: 'Kinh đô của vương quốc Chăm Pa trong giai đoạn 875–982, nay thuộc xã Đồng Dương, thành phố Đà Nẵng. Trung tâm chính trị và tôn giáo quan trọng của người Chăm.' },
  { id: 'den-noi-binh-da', name: 'Đền Nội Bình Đà', kind: 'di-tich', qid: 'Q49054330', era: 'Thời Hùng Vương',
    summary: 'Đền thờ Lạc Long Quân, vị Quốc tổ trong truyền thuyết của người Việt, nằm trong quần thể di tích làng cổ Bình Đà, huyện Thanh Oai, Hà Nội. Nơi lưu giữ nhiều hiện vật cổ quý giá.' },
  { id: 'dinh-hiep-ninh', name: 'Đình Hiệp Ninh', kind: 'di-tich', qid: 'Q137452374', era: 'Thế kỷ XIX',
    summary: 'Đình làng cổ tại thành phố Tây Ninh, xây dựng cách nay trên 100 năm với nhiều công trình điêu khắc tinh xảo. Được xếp hạng di tích lịch sử cấp quốc gia năm 1990.' },
  { id: 'cuu-dinh', name: 'Cửu Đỉnh nhà Nguyễn', kind: 'di-tich', qid: 'Q10752805', era: '1835 – 1837', heritageYear: 'Bảo vật quốc gia',
    summary: 'Chín đỉnh đồng lớn đặt trước sân Thế miếu trong Hoàng thành Huế, đúc từ mùa đông năm 1835 và khánh thành ngày 1-3-1837 thời vua Minh Mạng. Mỗi đỉnh khắc hình ảnh đất nước, là bảo vật quốc gia.' },
  { id: 'dien-kinh-thien', name: 'Điện Kính Thiên', kind: 'di-tich', qid: 'Q18415661', era: 'Thời Lê',
    summary: 'Chính điện trên trục trung tâm của Hoàng thành Thăng Long thời Lê, dựng dưới thời Lê Thái Tổ cuối năm 1428. Nay còn nền móng và đôi rồng đá quý giá.' },
  { id: 'chua-dau', name: 'Chùa Dâu', kind: 'di-tich', qid: 'Q2857598', era: 'Cổ đại',
    summary: 'Ngôi chùa được coi là có lịch sử hình thành sớm nhất Việt Nam, tại phường Trí Quả, thành phố Bắc Ninh. Trung tâm Phật giáo cổ xưa nhất, thờ Pháp Vân – nữ thần mây mưa.' },
  { id: 'chua-but-thap', name: 'Chùa Bút Tháp', kind: 'di-tich', qid: 'Q1091048', era: 'Cổ đại', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Chùa cổ bên đê hữu ngạn sông Đuống, phường Trí Quả, thành phố Bắc Ninh. Nổi tiếng với tượng Quan Âm thiên thủ thiên nhãn bằng gỗ lớn nhất Việt Nam, là di tích quốc gia đặc biệt.' },
  { id: 'chua-bo-da', name: 'Chùa Bổ Đà', kind: 'di-tich', qid: 'Q10748387', era: 'Cổ đại',
    summary: 'Chùa cổ trên ngọn núi Phượng Hoàng, phường Vân Hà, thành phố Bắc Ninh, bờ tả dòng sông Cầu. Một trong những ngôi chùa độc đáo nhất vùng đất Kinh Bắc, trung tâm Phật giáo lớn.' },
  { id: 'chua-vinh-nghiem-bn', name: 'Chùa Vĩnh Nghiêm (Bắc Ninh)', kind: 'di-tich', qid: 'Q10748589', era: 'Thời Trần', heritageYear: 'Di sản UNESCO 2025',
    summary: 'Chùa cổ còn gọi chùa Đức La, tại phường Tân An, thành phố Bắc Ninh, thuộc Quần thể di tích và danh thắng Yên Tử – Vĩnh Nghiêm – Côn Sơn, Kiếp Bạc (UNESCO 2025). Nơi phát tích Tam Tổ phái Thiền Trúc Lâm.' },
  { id: 'dia-dao-phu-tho-hoa', name: 'Địa đạo Phú Thọ Hòa', kind: 'di-tich', qid: 'Q125344713', era: 'Thập niên 1960',
    summary: 'Địa đạo dài khoảng 10 km tại quận Tân Phú, TP. Hồ Chí Minh, đào trong kháng chiến chống Mỹ. Công trình quân sự ngầm phục vụ chiến đấu và sinh hoạt của nhân dân.' },
  { id: 'chua-vinh-nghiem-hcm', name: 'Chùa Vĩnh Nghiêm (TP. Hồ Chí Minh)', kind: 'di-tich', qid: 'Q7932538', era: '1964 – 1971',
    summary: 'Ngôi chùa lớn tại quận 3, TP. Hồ Chí Minh, xây từ 1964 đến 1971, mang kiến trúc Phật giáo truyền thống kết hợp hiện đại. Nơi thờ Phật và tổ chức các lễ lớn.' },
  { id: 'ho-tay', name: 'Hồ Tây', kind: 'danh-thang', qid: 'Q1187394', era: 'Cổ đại',
    summary: 'Hồ tự nhiên lớn nhất Hà Nội, diện tích khoảng 500 ha, gắn với nhiều truyền thuyết và di tích ven hồ như chùa Trấn Quốc, đền Quán Thánh. Không gian văn hóa của thủ đô.' },
  { id: 'ho-truc-bach', name: 'Hồ Trúc Bạch', kind: 'danh-thang', qid: 'Q1320141', era: 'Cổ đại',
    summary: 'Hồ nhỏ tại quận Ba Đình, Hà Nội, nguyên là một phần của Hồ Tây. Ven hồ có đền Quán Thánh và nhiều di tích lịch sử, văn hóa.' },
  { id: 'den-ngoc-son', name: 'Đền Ngọc Sơn', kind: 'di-tich', qid: 'Q3517494', era: 'Triều Nguyễn', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Đền thờ trên đảo Ngọc giữa hồ Hoàn Kiếm, Hà Nội, là di tích quốc gia đặc biệt. Gắn với truyền thuyết vua Lê trả gươm thần cho Rùa Vàng.' },
  { id: 'chua-tran-quoc', name: 'Chùa Trấn Quốc', kind: 'di-tich', qid: 'Q864770', era: 'Thế kỷ VI',
    summary: 'Chùa trên một hòn đảo phía Đông Hồ Tây, có lịch sử gần 1500 năm, được coi là lâu đời nhất ở Thăng Long – Hà Nội. Trung tâm Phật giáo của kinh thành dưới thời Lý và Trần.' },
  { id: 'cot-co-ha-noi', name: 'Cột cờ Hà Nội', kind: 'di-tich', qid: 'Q864752', era: '1805 – 1812',
    summary: 'Kỳ đài xây dựng cùng thời với thành Hà Nội dưới triều Nguyễn, bắt đầu năm 1805 và hoàn thành năm 1812. Gồm ba tầng đế và một thân cột, là một trong những biểu tượng của thủ đô.' },
  { id: 'chua-cau', name: 'Chùa Cầu', kind: 'di-tich', qid: 'Q1091054', era: 'Thế kỷ XVII',
    summary: 'Cầu cổ có mái che tại phố cổ Hội An, do thương nhân Nhật Bản xây từ thế kỷ XVII. Biểu tượng giao lưu văn hóa Việt – Nhật, thuộc Di sản Văn hóa Thế giới Hội An.' },
  { id: 'buu-dien-sai-gon', name: 'Bưu điện Sài Gòn', kind: 'di-tich', qid: 'Q2227270', era: '1886 – 1891',
    summary: 'Công trình kiến trúc tiêu biểu tại TP. Hồ Chí Minh, người Pháp xây dựng khoảng 1886–1891 theo đồ án của kiến trúc sư Marie-Alfred Foulhoux, phong cách chiết trung. Nay là điểm tham quan nổi tiếng.' },
  { id: 'cho-ben-thanh', name: 'Chợ Bến Thành', kind: 'di-tich', qid: 'Q3232879', era: '1912',
    summary: 'Ngôi chợ tại phường Bến Thành, TP. Hồ Chí Minh, khởi công xây dựng từ năm 1912. Hình ảnh đồng hồ ở cửa nam được xem là biểu tượng không chính thức của thành phố.' },
  { id: 'nha-tho-duc-ba-sai-gon', name: 'Nhà thờ Đức Bà Sài Gòn', kind: 'di-tich', qid: 'Q428129', era: '1877 – 1880',
    summary: 'Nhà thờ chính tòa của Tổng giáo phận Sài Gòn tại trung tâm TP. Hồ Chí Minh, xây dựng cuối thế kỷ XIX. Kiến trúc đặc sắc với hai tháp chuông cao, là biểu tượng của thành phố.' },
  { id: 'chua-giac-lam', name: 'Chùa Giác Lâm', kind: 'di-tich', qid: 'Q3360457', era: 'Thế kỷ XVIII',
    summary: 'Một trong những ngôi chùa cổ nhất TP. Hồ Chí Minh, tổ đình của phái Thiền Lâm Tế tông ở Nam Bộ. Nay là di tích lịch sử – văn hóa quốc gia.' },
  { id: 'chua-ngoc-hoang', name: 'Chùa Ngọc Hoàng', kind: 'di-tich', qid: 'Q6121304', era: 'Đầu thế kỷ XX',
    summary: 'Chùa thờ Ngọc Hoàng (tên chữ Phước Hải Tự) tại phường Tân Định, TP. Hồ Chí Minh, xây từ đầu thế kỷ XX. Kiến trúc đặc sắc với nhiều tượng thần và phù điêu trang trí.' },
  { id: 'lang-ong-ba-chieu', name: 'Lăng Ông Bà Chiểu', kind: 'di-tich', qid: 'Q7818628', era: 'Thế kỷ XIX',
    summary: 'Quần thể lăng mộ và miếu thờ Tả quân Lê Văn Duyệt (1764–1832) tại phường Gia Định, TP. Hồ Chí Minh. Di tích lịch sử văn hóa quốc gia, gắn với lịch sử Gia Định.' },
  { id: 'thao-cam-vien', name: 'Thảo Cầm Viên Sài Gòn', kind: 'danh-thang', qid: 'Q3162430', era: '1864',
    summary: 'Công viên bảo tồn động vật – thực vật rộng hơn 20 ha ở TP. Hồ Chí Minh, được xem là vườn thú lâu đời nhất Việt Nam. Nơi bảo tồn nhiều loài động thực vật quý hiếm.' },
  { id: 'chua-keo', name: 'Chùa Keo', kind: 'di-tich', qid: 'Q10748440', era: 'Cổ đại', heritageYear: 'Di tích Quốc gia đặc biệt',
    summary: 'Chùa cổ (tên chữ Thần Quang tự) tại xã Vũ Tiên, tỉnh Hưng Yên, trước đây thuộc huyện Vũ Thư, tỉnh Thái Bình cũ. Công trình kiến trúc nghệ thuật có giá trị, là Di tích quốc gia đặc biệt.' },
  { id: 'chua-chuong', name: 'Chùa Chuông', kind: 'di-tich', qid: 'Q3360470', era: 'Cổ đại',
    summary: 'Chùa cổ (tên chữ Kim Chung Tự) tại phường Hiến Nam, thành phố Hưng Yên, nằm trong quần thể di tích Phố Hiến. Được mệnh danh là “Phố Hiến đệ nhất danh thắng”.' },
  { id: 'deo-pha-din', name: 'Đèo Pha Đin', kind: 'danh-thang', qid: 'Q10840547', era: '1954',
    summary: 'Con đèo dài 32 km trên quốc lộ 6 ở vùng giáp ranh Sơn La và Điện Biên. Được xếp vào một trong tứ đại đỉnh đèo vùng miền núi phía Bắc, gắn với chiến dịch Điện Biên Phủ năm 1954.' },
  { id: 'sa-huynh', name: 'Sa Huỳnh', kind: 'di-tich', qid: 'Q10812144', era: 'Thời đại đồ sắt',
    summary: 'Cửa biển và di chỉ khảo cổ tại huyện Đức Phổ, Quảng Ngãi, nơi phát hiện văn hóa Sa Huỳnh thời đại đồ sắt. Nghĩa trang cổ với hàng nghìn mộ chum đặc trưng.' }
];

const landmarks = JSON.parse(await readFile(path, 'utf8'));
const have = new Set(landmarks.map((l) => l.id));
const todo = NEW.filter((n) => !have.has(n.id));
if (!todo.length) {
  console.log('add-landmarks: nothing to add (all ids present)');
  process.exit(0);
}

// Wikidata: coordinates (when the entry has none) and the Vietnamese Wikipedia article title.
const qids = todo.map((n) => n.qid).filter(Boolean);
const entities = await wikidata(qids);

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const added = [];
for (const n of todo) {
  const e = entities[n.qid];
  const wd = e?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
  const coords = n.coords ?? (wd ? [round(wd.latitude, 5), round(wd.longitude, 5)] : null);
  if (!coords) throw new Error(`${n.id}: no coordinates (add coords + coordsFrom)`);
  const point = [coords[1], coords[0]];
  let province = provinces.find((p) => inGeometry(p.geometry, point));
  if (!province) {
    const [d, p] = provinces.map((p) => [kmToGeometry(p.geometry, point), p]).sort((a, b) => a[0] - b[0])[0];
    if (d > COAST_KM) throw new Error(`${n.id}: ${d.toFixed(1)} km from the nearest province`);
    province = p;
  }
  const sources = [];
  if (e) sources.push({ title: `Wikidata ${n.qid}${n.coordsFrom ? '' : ' (toạ độ)'}`, url: `https://www.wikidata.org/wiki/${n.qid}`, license: 'CC0 1.0' });
  if (n.coordsFrom === 'nominatim') sources.push({ title: 'OpenStreetMap (Nominatim, toạ độ)', url: 'https://www.openstreetmap.org/', license: 'ODbL 1.0' });
  const article = e?.sitelinks?.viwiki?.title;
  if (article) sources.push({ title: `Wikipedia tiếng Việt: ${article} (đối chiếu, không chép)`, url: `https://vi.wikipedia.org/wiki/${encodeURIComponent(article.replaceAll(' ', '_'))}`, license: 'CC BY-SA 4.0' });
  added.push({
    id: n.id, name: n.name, kind: n.kind, aliases: n.aliases, provinceId: province.properties.id, coords,
    ...(n.coordsFrom ? { coordsFrom: n.coordsFrom } : {}), ...(n.coordsNote ? { coordsNote: n.coordsNote } : {}),
    era: n.era, summary: n.summary, ...(n.heritageYear ? { heritageYear: n.heritageYear } : {}),
    ...(n.battles ? { battles: n.battles } : {}), ...(n.lessonIds ? { lessonIds: n.lessonIds } : {}),
    qid: n.qid, sources, illustrative: true, verifiedImage: false
  });
}

const out = [...landmarks, ...added];
await writeFile(path, JSON.stringify(out, null, 2) + '\n');
const byProvince = new Set(out.map((l) => l.provinceId));
console.log(`add-landmarks: +${added.length} → ${out.length} landmarks in ${byProvince.size} of ${provinces.length} units`);
