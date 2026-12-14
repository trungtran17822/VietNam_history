/**
 * Curated First-Person Witness Narrator Blueprints for ALL 31 Chạm Sử lessons.
 * Every narrator is historically grounded in the lesson's era and geography,
 * paired with verified existing WebP assets under `frontend/public/`.
 */
export const LESSON_POV_BLUEPRINTS = {
  'bai-1-lien-xo': {
    chapters: 5,
    narrator: {
      name: 'A-lếch-xây',
      role: 'Phóng viên trẻ tại Mát-xcơ-va',
      era: '1918–1945',
      location: 'Mát-xcơ-va, nước Nga & Liên Xô',
      portraits: {
        worried: 'assets/pov/bai-1-lien-xo/alexei-worried.webp',
        determined: 'assets/pov/bai-1-lien-xo/alexei-determined.webp',
        passionate: 'assets/pov/bai-1-lien-xo/alexei-passionate.webp',
        hopeful: 'assets/pov/bai-1-lien-xo/alexei-hopeful.webp'
      }
    },
    filmTitle: 'Nhật ký của A-lếch-xây: Nước Nga & Liên Xô (1918–1945)',
    sensoryFrame: 'Bên bàn gỗ nhỏ gần quảng trường đỏ phủ tuyết tại Mát-xcơ-va',
    voiceRegister: 'nhà báo trực tiếp ghi chép từng chuyển biến kinh tế – xã hội và chiến sự',
    gallery: [
      'assets/pov/bai-1-lien-xo/scene-01.webp',
      'assets/pov/bai-1-lien-xo/scene-02.webp',
      'assets/pov/bai-1-lien-xo/scene-03.webp',
      'assets/pov/bai-1-lien-xo/scene-04.webp',
      'assets/pov/bai-1-lien-xo/scene-05.webp',
      'assets/pov/bai-1-lien-xo/scene-06.webp',
      'assets/pov/bai-1-lien-xo/scene-07.webp',
      'assets/pov/bai-1-lien-xo/scene-08.webp'
    ]
  },
  'bai-2-chau-au-my': {
    chapters: 5,
    narrator: {
      name: 'Cla-ra Mơ-lơ',
      role: 'Phóng viên kinh tế quốc tế tại Pa-ri & Niu Oóc',
      era: '1918–1945',
      location: 'Châu Âu & Nước Mỹ'
    },
    filmTitle: 'Nhật ký của Cla-ra: Châu Âu & Nước Mỹ giữa hai cuộc thế chiến (1918–1945)',
    sensoryFrame: 'Trên những con phố công nghiệp ồn ã từ Pa-ri sang phố Uôn ở Niu Oóc',
    voiceRegister: 'người quan sát nhạy bén trước những cơn địa chấn kinh tế và chính trị phương Tây',
    gallery: ['lessons/bai-2-chau-au-my.webp']
  },
  'bai-3-chau-a': {
    chapters: 5,
    narrator: {
      name: 'Trần Minh Hải',
      role: 'Thuyền viên thương cảng Đông Á – Đông Nam Á',
      era: '1918–1945',
      location: 'Thượng Hải, Tô-ky-ô & Đông Nam Á'
    },
    filmTitle: 'Hải trình của Minh Hải: Châu Á thức tỉnh (1918–1945)',
    sensoryFrame: 'Từ boong tàu thương mại cập các hải cảng lớn dọc bờ biển châu Á',
    voiceRegister: 'chứng nhân theo dõi làn sóng giải phóng dân tộc và chuyển biến quân phiệt ở châu Á',
    gallery: ['lessons/bai-3-chau-a.webp']
  },
  'bai-4-chien-tranh-the-gioi-2': {
    chapters: 5,
    narrator: {
      name: 'Éc-nét Vô-lơ',
      role: 'Thông tín viên mặt trận châu Âu – Thái Bình Dương',
      era: '1939–1945',
      location: 'Châu Âu, Xta-lin-grát & Thái Bình Dương'
    },
    filmTitle: 'Hồ sơ chiến trường của Éc-nét: Thế chiến thứ hai (1939–1945)',
    sensoryFrame: 'Giữa tiếng còi báo động phòng không và những bản tin điện báo khẩn cấp từ các mặt trận',
    voiceRegister: 'phóng viên chiến trường ghi lại bước ngoặt từ phòng thủ tới tổng phản công của phe Đồng minh',
    gallery: [
      'lessons/bai-4-chien-tranh-the-gioi-2.webp',
      'assets/pov/bai-1-lien-xo/scene-07.webp',
      'assets/pov/bai-1-lien-xo/scene-08.webp'
    ]
  },
  'bai-5-phong-trao-1918-1930': {
    chapters: 5,
    narrator: {
      name: 'Nguyễn Văn Tâm',
      role: 'Thợ cơ khí trẻ ở cảng Sài Gòn – Chợ Lớn',
      era: '1918–1930',
      location: 'Sài Gòn & Hà Nội'
    },
    filmTitle: 'Nhật ký của anh Tâm: Phong trào dân tộc dân chủ Việt Nam (1918–1930)',
    sensoryFrame: 'Dưới ánh đèn dầu trong xưởng máy cảng Ba Son và những trang báo tiến bộ truyền tay',
    voiceRegister: 'người thợ trẻ trực tiếp chứng kiến cuộc khai thác thuộc địa và khí thế đấu tranh mới',
    gallery: [
      'lessons/bai-5-phong-trao-1918-1930.webp',
      'atlas/photos/ben-nha-rong/0.webp',
      'atlas/photos/hoa-lo/0.webp'
    ]
  },
  'bai-6-nguyen-ai-quoc-thanh-lap-dang': {
    chapters: 5,
    narrator: {
      name: 'Lê Thanh Sơn',
      role: 'Thanh niên yêu nước học lớp huấn luyện tại Quảng Châu',
      era: '1918–1930',
      location: 'Pa-ri, Quảng Châu & Hương Cảng'
    },
    filmTitle: 'Ký ức của Thanh Sơn: Hành trình Nguyễn Ái Quốc & Ngày thành lập Đảng',
    sensoryFrame: 'Bên những số báo Thanh niên in thạch còn thơm mùi mực và căn phòng họp bí mật mùa xuân 1930',
    voiceRegister: 'học trò trực tiếp tiếp thu ánh sáng cách mạng và chứng kiến bước ngoặt hợp nhất ba tổ chức cộng sản',
    gallery: [
      'lessons/bai-6-nguyen-ai-quoc-thanh-lap-dang.webp',
      'atlas/photos/kim-lien/0.webp',
      'atlas/photos/ben-nha-rong/0.webp'
    ]
  },
  'bai-7-phong-trao-1930-1939': {
    chapters: 5,
    narrator: {
      name: 'Hoàng Thị Mai',
      role: 'Cô giáo làng tại Nghệ An – Hà Tĩnh',
      era: '1930–1939',
      location: 'Nghệ – Tĩnh & Hà Nội'
    },
    filmTitle: 'Ghi chép của cô giáo Mai: Từ Xô viết Nghệ – Tĩnh đến Mặt trận Dân chủ (1930–1939)',
    sensoryFrame: 'Giữa tiếng trống ngũ liên vang dậy làng quê Nghệ – Tĩnh và khí thế mít-tinh đòi dân sinh dân chủ',
    voiceRegister: 'nữ trí thức đồng hành cùng nông dân và công nhân qua hai cao trào cách mạng lớn',
    gallery: [
      'lessons/bai-7-phong-trao-1930-1939.webp',
      'atlas/photos/kim-lien/0.webp',
      'atlas/photos/hoa-lo/0.webp',
      'atlas/photos/nha-tu-con-dao/0.webp'
    ]
  },
  'bai-8-cach-mang-thang-tam-1945': {
    chapters: 5,
    narrator: {
      name: 'Phạm Quốc Hùng',
      role: 'Chiến sĩ tự vệ cứu quốc từ Tân Trào về Hà Nội',
      era: '1939–1945',
      location: 'Pác Bó, Tân Trào, Hà Nội – Huế – Sài Gòn'
    },
    filmTitle: 'Nhật ký mùa thu của Quốc Hùng: Cách mạng tháng Tám 1945',
    sensoryFrame: 'Dưới tán cây đa Tân Trào rồi hòa vào biển cờ đỏ sao vàng rợp trời Ba Đình ngày 2-9-1945',
    voiceRegister: 'người chiến sĩ trực tiếp đi qua thời khắc chuyển mình lịch sử giành độc lập dân tộc',
    gallery: [
      'lessons/bai-8-cach-mang-thang-tam-1945.webp',
      'atlas/photos/pac-bo/0.webp',
      'atlas/photos/tan-trao/0.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'atlas/photos/kinh-thanh-hue/0.webp',
      'atlas/photos/ben-nha-rong/0.webp'
    ]
  },
  'bai-9-chien-tranh-lanh': {
    chapters: 5,
    narrator: {
      name: 'Hăng-ri Đu-pông',
      role: 'Nhà báo ngoại giao theo dõi diễn đàn Liên hợp quốc',
      era: '1947–1989',
      location: 'Béc-lin, Niu Oóc & châu Âu'
    },
    filmTitle: 'Hồ sơ đối đầu của Hăng-ri: Chiến tranh lạnh (1947–1989)',
    sensoryFrame: 'Đứng trước bức tường chia cắt thành phố Béc-lin và phòng họp căng thẳng của Hội đồng Bảo an',
    voiceRegister: 'nhà báo quốc tế dõi theo sự đối đầu Đông – Tây kéo dài hơn bốn thập kỉ cho tới ngày chấm dứt',
    gallery: ['lessons/bai-9-chien-tranh-lanh.webp']
  },
  'bai-10-lien-xo-dong-au-1945-1991': {
    chapters: 5,
    narrator: {
      name: 'I-ri-na Pê-trô-va',
      role: 'Kỹ sư hàng không vũ trụ tại Mát-xcơ-va',
      era: '1945–1991',
      location: 'Liên Xô & các nước Đông Âu'
    },
    filmTitle: 'Hồi ức của I-ri-na: Liên Xô & Đông Âu từ đỉnh cao đến biến cố 1991',
    sensoryFrame: 'Từ đêm phóng vệ tinh Xput-ních 1 rực sáng bầu trời tới những ngày cuối tháng 12-1991 đầy suy tư',
    voiceRegister: 'nữ kỹ sư trực tiếp trải qua công cuộc khôi phục, thành tựu khoa học và khủng hoảng cải tổ',
    gallery: [
      'lessons/bai-10-lien-xo-dong-au-1945-1991.webp',
      'assets/pov/bai-1-lien-xo/scene-08.webp'
    ]
  },
  'bai-11-my-tay-au-1945-1991': {
    chapters: 5,
    narrator: {
      name: 'Đa-vít Lô-ren',
      role: 'Chuyên viên kinh tế thương mại xuyên Đại Tây Dương',
      era: '1945–1991',
      location: 'Oasinhtơn & Brúc-xen'
    },
    filmTitle: 'Góc nhìn của Đa-vít: Nước Mỹ & Tây Âu thời hậu chiến (1945–1991)',
    sensoryFrame: 'Tại các trung tâm tài chính Niu Oóc và hành lang đàm phán liên kết kinh tế Tây Âu',
    voiceRegister: 'chuyên viên quan sát sức mạnh kinh tế – khoa học Mỹ cùng quá trình hội nhập Cộng đồng châu Âu',
    gallery: ['lessons/bai-11-my-tay-au-1945-1991.webp']
  },
  'bai-12-my-la-tinh-1945-1991': {
    chapters: 5,
    narrator: {
      name: 'Cát-lốt Mên-đét',
      role: 'Sinh viên lịch sử tại La Ha-ba-na',
      era: '1945–1991',
      location: 'Cu-ba & khu vực Mỹ La-tinh'
    },
    filmTitle: 'Nhật ký của Cát-lốt: Lục địa bùng cháy Mỹ La-tinh (1945–1991)',
    sensoryFrame: 'Giữa không khí sôi sục của quảng trường La Ha-ba-na ngày 1-1-1959 và phong trào giành chủ quyền khu vực',
    voiceRegister: 'người trẻ chứng kiến thắng lợi cách mạng Cu-ba và khát vọng độc lập tự chủ khắp Mỹ La-tinh',
    gallery: ['lessons/bai-12-my-la-tinh-1945-1991.webp']
  },
  'bai-13-chau-a-1945-1991': {
    chapters: 5,
    narrator: {
      name: 'Kên-ji Ta-na-ka',
      role: 'Phóng viên khu vực châu Á – Thái Bình Dương',
      era: '1945–1991',
      location: 'Tô-ky-ô, Bắc Kinh, Niu Đê-li & Đông Nam Á'
    },
    filmTitle: 'Ghi chép của Kên-ji: Châu Á vươn mình (1945–1991)',
    sensoryFrame: 'Trên những chuyến tàu cao tốc đầu tiên ở Nhật Bản tới hội nghị thành lập ASEAN tại Băng Cốc',
    voiceRegister: 'nhà báo theo dõi sự hồi sinh thần kì của Nhật Bản, cải cách Trung Quốc, độc lập Ấn Độ và ASEAN',
    gallery: ['lessons/bai-13-chau-a-1945-1991.webp']
  },
  'bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946': {
    chapters: 5,
    narrator: {
      name: 'Trần Thị Lan',
      role: 'Giáo viên lớp Bình dân học vụ tại Hà Nội',
      era: '1945–1946',
      location: 'Hà Nội & Nam Bộ'
    },
    filmTitle: 'Trang sổ của cô Lan: Năm đầu tiên giữ vững nền độc lập (1945–1946)',
    sensoryFrame: 'Bên chiếc hũ gạo cứu đói, lớp học chữ đêm khuya và thùng phiếu Tổng tuyển cử ngày 6-1-1946',
    voiceRegister: 'nữ giáo viên sát cánh cùng nhân dân vượt qua tình thế nghìn cân treo sợi tóc',
    gallery: [
      'lessons/bai-14-xay-dung-bao-ve-chinh-quyen-1945-1946.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'atlas/photos/cot-co-ha-noi/0.webp',
      'atlas/photos/ben-nha-rong/0.webp'
    ]
  },
  'bai-15-khang-chien-chong-phap-1946-1950': {
    chapters: 5,
    narrator: {
      name: 'Vũ Đình Khang',
      role: 'Liên lạc viên chiến khu Việt Bắc',
      era: '1946–1950',
      location: 'Hà Nội, ATK Định Hóa & Cao Bằng – Lạng Sơn'
    },
    filmTitle: 'Hành trình của Đình Khang: Toàn quốc kháng chiến đến Biên giới 1950',
    sensoryFrame: 'Từ những chiến luỹ phố cổ Hà Nội mùa đông 1946 tới rừng núi chiến khu Việt Bắc và đường số 4',
    voiceRegister: 'chiến sĩ liên lạc truyền tin qua chiến dịch Việt Bắc 1947 và Biên giới thu – đông 1950',
    gallery: [
      'lessons/bai-15-khang-chien-chong-phap-1946-1950.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'atlas/photos/atk-dinh-hoa/0.webp',
      'atlas/photos/tan-trao/0.webp',
      'atlas/photos/pac-bo/0.webp',
      'atlas/photos/chi-lang/0.webp'
    ]
  },
  'bai-16-khang-chien-chong-phap-1951-1954': {
    chapters: 5,
    narrator: {
      name: 'Nguyễn Minh Tuấn',
      role: 'Chiến sĩ dân công hỏa tuyến vượt đèo Pha Đin',
      era: '1951–1954',
      location: 'Việt Bắc, Tây Bắc & Điện Biên Phủ'
    },
    filmTitle: 'Nhật ký của Minh Tuấn: Tiến tới Điện Biên Phủ & Hiệp định Giơ-ne-vơ (1951–1954)',
    sensoryFrame: 'Đẩy chiếc xe đạp thồ vượt dốc đèo Pha Đin dưới mưa rừng hướng về lòng chảo Điện Biên Phủ',
    voiceRegister: 'người chiến sĩ chứng kiến hậu phương lớn mạnh, 56 ngày đêm Điện Biên và thắng lợi ngoại giao Giơ-ne-vơ',
    gallery: [
      'lessons/bai-16-khang-chien-chong-phap-1951-1954.webp',
      'atlas/photos/atk-dinh-hoa/0.webp',
      'atlas/photos/deo-pha-din/0.webp',
      'atlas/photos/dien-bien-phu/0.webp',
      'atlas/photos/hien-luong/0.webp'
    ]
  },
  'bai-17-viet-nam-1954-1965': {
    chapters: 5,
    narrator: {
      name: 'Lê Thị Hoa',
      role: 'Nữ thanh niên cầu Hiền Lương & hậu phương miền Bắc',
      era: '1954–1965',
      location: 'Vĩ tuyến 17, miền Bắc & Bến Tre – Nam Bộ'
    },
    filmTitle: 'Thư gửi hai miền của chị Hoa: Việt Nam (1954–1965)',
    sensoryFrame: 'Đứng bên bờ Bắc sông Bến Hải nhìn qua cầu Hiền Lương, lòng hướng về đồng bào Đồng khởi miền Nam',
    voiceRegister: 'nhân chứng hai nhiệm vụ chiến lược: xây dựng miền Bắc và đánh bại Chiến tranh đặc biệt ở miền Nam',
    gallery: [
      'lessons/bai-17-viet-nam-1954-1965.webp',
      'atlas/photos/hien-luong/0.webp',
      'atlas/photos/dia-dao-vinh-moc/0.webp',
      'atlas/photos/nghia-trang-truong-son/0.webp',
      'atlas/photos/dia-dao-cu-chi/0.webp'
    ]
  },
  'bai-18-viet-nam-1965-1975': {
    chapters: 5,
    narrator: {
      name: 'Trương Quang Dũng',
      role: 'Phóng viên mặt trận Trường Sơn – Sài Gòn',
      era: '1965–1975',
      location: 'Ngã ba Đồng Lộc, Quảng Trị, Hà Nội & Sài Gòn'
    },
    filmTitle: 'Cuốn phim của Quang Dũng: Mười năm đi tới đại thắng mùa Xuân 1975',
    sensoryFrame: 'Dọc tuyến đường Trường Sơn rực lửa tới bầu trời Hà Nội 12 ngày đêm và Dinh Độc Lập trưa 30-4-1975',
    voiceRegister: 'phóng viên chiến trường ghi lại ý chí kiên cường của cả dân tộc tới ngày non sông thu về một mối',
    gallery: [
      'lessons/bai-18-viet-nam-1965-1975.webp',
      'atlas/photos/nga-ba-dong-loc/0.webp',
      'atlas/photos/thanh-co-quang-tri/0.webp',
      'atlas/photos/dia-dao-cu-chi/0.webp',
      'atlas/photos/kinh-thanh-hue/0.webp',
      'atlas/photos/dinh-doc-lap/0.webp'
    ]
  },
  'bai-19-viet-nam-1976-1991': {
    chapters: 5,
    narrator: {
      name: 'Đặng Văn Bình',
      role: 'Kỹ sư nông nghiệp tham gia công cuộc Đổi mới 1986',
      era: '1976–1991',
      location: 'Hà Nội, biên giới Tổ quốc & đồng bằng sông Cửu Long'
    },
    filmTitle: 'Sổ tay của kỹ sư Bình: Thống nhất, bảo vệ Tổ quốc & Khởi đầu Đổi mới (1976–1991)',
    sensoryFrame: 'Từ ngày Tổng tuyển cử thống nhất đất nước 1976 tới những mùa lúa bội thu đầu tiên sau Đại hội VI năm 1986',
    voiceRegister: 'người kỹ sư chứng kiến những thử thách hậu chiến, cuộc chiến đấu bảo vệ biên giới và bước ngoặt Đổi mới',
    gallery: [
      'lessons/bai-19-viet-nam-1976-1991.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'atlas/photos/phu-quoc/0.webp',
      'atlas/photos/hoang-sa/0.webp',
      'atlas/photos/truong-sa/0.webp'
    ]
  },
  'bai-20-trat-tu-the-gioi-moi-1991-nay': {
    chapters: 5,
    narrator: {
      name: 'Nguyễn Thu Hà',
      role: 'Chuyên viên nghiên cứu quan hệ quốc tế',
      era: '1991–nay',
      location: 'Hà Nội & các diễn đàn đa phương'
    },
    filmTitle: 'Góc nhìn của Thu Hà: Trật tự thế giới đa cực từ 1991 đến nay',
    sensoryFrame: 'Tại phòng hội nghị quốc tế theo dõi sự dịch chuyển từ thế giới hai cực sang xu thế đa cực nhiều trung tâm',
    voiceRegister: 'chuyên viên phân tích các xu thế hòa bình, hợp tác, cạnh tranh chiến lược và vai trò Liên hợp quốc',
    gallery: ['lessons/bai-20-trat-tu-the-gioi-moi-1991-nay.webp']
  },
  'bai-21-nga-my-1991-nay': {
    chapters: 5,
    narrator: {
      name: 'An-na Va-xi-li-ê-va',
      role: 'Biên tập viên thời sự quốc tế',
      era: '1991–nay',
      location: 'Mát-xcơ-va & Oasinhtơn'
    },
    filmTitle: 'Bản tin của An-na: Liên bang Nga & Nước Mỹ từ 1991 đến nay',
    sensoryFrame: 'Từ quảng trường Mát-xcơ-va thập niên 1990 sang trung tâm công nghệ và tài chính Hoa Kỳ đầu thế kỉ XXI',
    voiceRegister: 'biên tập viên theo dõi quá trình phục hồi vị thế của Liên bang Nga và chiến lược toàn cầu của Mỹ',
    gallery: ['lessons/bai-21-nga-my-1991-nay.webp']
  },
  'bai-22-chau-a-1991-nay': {
    chapters: 5,
    narrator: {
      name: 'Phạm Gia Bảo',
      role: 'Phóng viên kinh tế khu vực châu Á',
      era: '1991–nay',
      location: 'Bắc Kinh, Tô-ky-ô, Niu Đê-li & Đông Nam Á'
    },
    filmTitle: 'Chuyến công tác của Gia Bảo: Châu Á năng động từ 1991 đến nay',
    sensoryFrame: 'Giữa nhịp sống sôi động của các khu kinh tế công nghệ cao Trung Quốc, Ấn Độ, Nhật Bản và cộng đồng ASEAN',
    voiceRegister: 'nhà báo ghi nhận sự trỗi dậy kinh tế châu Á và tiến trình xây dựng Cộng đồng ASEAN',
    gallery: ['lessons/bai-22-chau-a-1991-nay.webp']
  },
  'bai-23-cong-cuoc-doi-moi-1991-nay': {
    chapters: 5,
    narrator: {
      name: 'Trần Ngọc Ánh',
      role: 'Doanh nhân trẻ ngành công nghệ & xuất khẩu',
      era: '1991–nay',
      location: 'Hà Nội, TP. Hồ Chí Minh & Đà Nẵng'
    },
    filmTitle: 'Hành trình của Ngọc Ánh: Việt Nam Đổi mới và Hội nhập (1991–nay)',
    sensoryFrame: 'Từ những năm tháng mở cửa gia nhập ASEAN, WTO đến nền kinh tế số hội nhập sâu rộng hôm nay',
    voiceRegister: 'thế hệ trẻ thụ hưởng và đóng góp trực tiếp vào thành tựu kinh tế, văn hóa, đối ngoại của đất nước',
    gallery: [
      'lessons/bai-23-cong-cuoc-doi-moi-1991-nay.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'atlas/photos/dinh-doc-lap/0.webp',
      'atlas/photos/cat-ba/0.webp'
    ]
  },
  'bai-24-cach-mang-khkt-toan-cau-hoa': {
    chapters: 5,
    narrator: {
      name: 'Lê Minh Khôi',
      role: 'Kỹ sư công nghệ thông tin & nghiên cứu khoa học',
      era: 'Từ những năm 40 thế kỉ XX đến nay',
      location: 'Trung tâm nghiên cứu & kết nối toàn cầu'
    },
    filmTitle: 'Sổ tay của Minh Khôi: Cách mạng khoa học – kĩ thuật & Toàn cầu hoá',
    sensoryFrame: 'Từ phòng thí nghiệm máy tính điện tử thế hệ đầu tới mạng lưới Internet và trí tuệ nhân tạo toàn cầu',
    voiceRegister: 'kỹ sư công nghệ nhìn rõ cả cơ hội phát triển vượt bậc lẫn thách thức của toàn cầu hoá',
    gallery: [
      'lessons/bai-24-cach-mang-khkt-toan-cau-hoa.webp',
      'atlas/photos/pho-co-hoi-an/0.webp',
      'atlas/photos/thanh-dien-hai/0.webp'
    ]
  },
  'chu-de-3-chu-quyen-bien-dong': {
    chapters: 5,
    narrator: {
      name: 'Nguyễn Hải Nam',
      role: 'Cán bộ hải dương học & ngư dân Lý Sơn',
      era: 'Thế kỉ XVII–nay',
      location: 'Lý Sơn, Quần đảo Hoàng Sa & Quần đảo Trường Sa'
    },
    filmTitle: 'Hải trình của Hải Nam: Bảo vệ chủ quyền Biển Đông, Hoàng Sa & Trường Sa',
    sensoryFrame: 'Đứng trên mũi tàu giữa biển xanh bao la, mang theo châu bản triều Nguyễn và hải đồ khẳng định chủ quyền thiêng liêng',
    voiceRegister: 'người con miền biển gắn bó máu thịt với Quần đảo Hoàng Sa (TP. Đà Nẵng) và Quần đảo Trường Sa (Tỉnh Khánh Hòa)',
    gallery: [
      'lessons/chu-de-3-chu-quyen-bien-dong.webp',
      'atlas/photos/hoang-sa/0.webp',
      'atlas/photos/truong-sa/0.webp',
      'atlas/photos/truong-sa/1.webp',
      'atlas/photos/cuu-dinh/0.webp',
      'atlas/photos/ly-son/0.webp'
    ]
  },
  'dien-bien-phu-1954': {
    chapters: 5,
    narrator: {
      name: 'Hoàng Văn Chiến',
      role: 'Chiến sĩ pháo binh Đại đoàn 351 tại Điện Biên Phủ',
      era: '1953–1954',
      location: 'Lòng chảo Điện Biên Phủ'
    },
    filmTitle: 'Nhật ký pháo thủ Văn Chiến: 56 ngày đêm Điện Biên Phủ (1954)',
    sensoryFrame: 'Vai kề vai kéo pháo trên sườn núi dốc đứng, rồi bám từng thước chiến hào siết chặt tập đoàn cứ điểm',
    voiceRegister: 'người lính trực tiếp tham gia ba đợt tiến công từ Him Lam, Độc Lập, đồi A1 tới hầm Đờ Cát',
    gallery: [
      'lessons/dien-bien-phu-1954.webp',
      'atlas/photos/dien-bien-phu/0.webp',
      'landing/media/dien-bien.webp',
      'landing/media/dien-bien-di-tich.webp'
    ]
  },
  'chien-dich-ho-chi-minh-1975': {
    chapters: 5,
    narrator: {
      name: 'Nguyễn Văn Hùng',
      role: 'Chiến sĩ bộ binh cánh quân tiến vào Sài Gòn',
      era: '1975',
      location: 'Tây Nguyên, Huế – Đà Nẵng & Sài Gòn'
    },
    filmTitle: 'Hành quân thần tốc của Văn Hùng: Chiến dịch Hồ Chí Minh (1975)',
    sensoryFrame: 'Ngồi trên xe tải tiến quân thần tốc qua năm hướng hợp vây hướng thẳng về Dinh Độc Lập trưa 30-4-1975',
    voiceRegister: 'người chiến sĩ trẻ chứng kiến phút giây lá cờ giải phóng tung bay kết thúc 21 năm kháng chiến chống Mỹ',
    gallery: [
      'lessons/chien-dich-ho-chi-minh-1975.webp',
      'atlas/photos/dinh-doc-lap/0.webp',
      'landing/media/doc-lap.webp',
      'landing/media/ho-chi-minh.webp'
    ]
  },
  'ngoc-hoi-ha-hoi-1789': {
    chapters: 5,
    narrator: {
      name: 'Bùi Văn Long',
      role: 'Chiến binh đạo quân trung tâm Tây Sơn',
      era: '1789',
      location: 'Tam Điệp, Hạ Hồi, Ngọc Hồi & Thăng Long'
    },
    filmTitle: 'Khí thế mùa xuân Kỷ Dậu của Văn Long: Ngọc Hồi – Đống Đa (1789)',
    sensoryFrame: 'Trong đêm giao thừa ăn Tết sớm tại Tam Điệp, rồi vác tấm mộc rơm tẩm nước tiến như vũ bão vào đồn Ngọc Hồi',
    voiceRegister: 'người lính Tây Sơn theo chân Hoàng đế Quang Trung thần tốc đại phá 29 vạn quân Thanh',
    gallery: [
      'lessons/ngoc-hoi-ha-hoi-1789.webp',
      'atlas/photos/ngoc-hoi/0.webp',
      'atlas/photos/ha-hoi/0.webp',
      'landing/media/tay-son.webp',
      'landing/media/thang-long.webp'
    ]
  },
  'rach-gam-xoai-mut-1785': {
    chapters: 5,
    narrator: {
      name: 'Trần Văn Đạt',
      role: 'Thủy binh Tây Sơn trên sông Tiền',
      era: '1785',
      location: 'Sông Tiền, Rạch Gầm – Xoài Mút (Mỹ Tho)'
    },
    filmTitle: 'Trận địa sông nước của Văn Đạt: Rạch Gầm – Xoài Mút (1785)',
    sensoryFrame: 'Ẩn mình dưới rặng bần xanh rậm ven cù lao Thới Sơn, chờ con nước ròng để tung trận phục kích trên sông Tiền',
    voiceRegister: 'chiến sĩ thủy binh trực tiếp thực hiện mưu kế nhử địch vào trận địa phục kích của Nguyễn Huệ',
    gallery: [
      'lessons/rach-gam-xoai-mut-1785.webp',
      'atlas/photos/rach-gam/0.webp',
      'atlas/photos/xoai-mut/0.webp',
      'atlas/photos/tay-son/0.webp'
    ]
  },
  'chi-lang-xuong-giang-1427': {
    chapters: 6,
    narrator: {
      name: 'Lê Đình Kiên',
      role: 'Nghĩa quân Lam Sơn mai phục ải Chi Lăng',
      era: '1427',
      location: 'Ải Chi Lăng, Cần Trạm, Phố Cát & thành Xương Giang'
    },
    filmTitle: 'Hào khí Lam Sơn của Đình Kiên: Chi Lăng – Xương Giang (1427)',
    sensoryFrame: 'Nằm phục trên vách đá dựng đứng hẻm núi Chi Lăng trong sương sớm, dõi theo cánh quân Liễu Thăng tiến vào ải',
    voiceRegister: 'nghĩa quân Lam Sơn thực hiện chiến thuật vây thành diệt viện giành độc lập cho Đại Việt',
    gallery: [
      'lessons/chi-lang-xuong-giang-1427.webp',
      'atlas/photos/chi-lang/0.webp',
      'atlas/photos/xuong-giang/0.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'landing/media/lam-kinh.webp'
    ]
  },
  'khang-chien-mong-nguyen-vuon-khong': {
    chapters: 6,
    narrator: {
      name: 'Phạm Hữu Nghĩa',
      role: 'Hương binh nhà Trần giữ thành Thăng Long & sông Bạch Đằng',
      era: '1285–1288',
      location: 'Thăng Long, Tây Kết, Chương Dương & sông Bạch Đằng'
    },
    filmTitle: 'Hào khí Đông A của Hữu Nghĩa: Vườn không nhà trống & Bạch Đằng (1285–1288)',
    sensoryFrame: 'Từ hội nghị Diên Hồng vang lời đồng thanh đánh giặc tới hàng cọc gỗ lim đóng kín lòng sông Bạch Đằng',
    voiceRegister: 'người dân binh Đại Việt thực hiện kế sách thanh dã và chứng kiến chiến thắng lẫy lừng thời Trần',
    gallery: [
      'lessons/khang-chien-mong-nguyen-vuon-khong.webp',
      'atlas/photos/bach-dang/0.webp',
      'atlas/photos/den-kiep-bac/0.webp',
      'atlas/photos/hoang-thanh-thang-long/0.webp',
      'landing/media/bach-dang-1288.webp',
      'landing/media/stakes.webp'
    ]
  }
};
