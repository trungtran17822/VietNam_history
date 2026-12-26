# Adaptive Learning cho học sinh: tranh luận và quyết định (2026-12-26)

Nguyên tắc đã chọn: **cùng một đích cho mọi học sinh, khác nhau ở mức hỗ trợ**. Ứng dụng không xếp loại học sinh và không cắt bớt nội dung của ai.

## 1. Engine cũ sai ở đâu

Đo trên code và nội dung thật, trước khi sửa:

| Tình huống | Kết quả đo được | Hệ quả |
|---|---|---|
| Trả lời đúng một câu 10 lần trong 10 phút | Lịch ôn nhảy lên 268 ngày | Học dồn được tính là nhớ lâu |
| Học sinh mới mở Ôn luyện | Bị hỏi Bài 10, Bài 11 chưa học | Câu sai không nói lên điều gì |
| Có 5 câu đã vững nhưng từng sai, và nhiều câu quá hạn | 5 câu đã vững chiếm hết phiên | Câu sắp quên không được hỏi |
| Sai cả 5 câu rồi bấm luyện thêm | Hỏi lại đúng 5 câu vừa thấy đáp án | Đo trí nhớ vài giây |
| Đúng dưới 6 giây | Tính là "nhớ dễ", hẹn rất xa | Thưởng cho đoán nhanh |
| Luôn chọn đáp án dài nhất | Đúng 144/174 câu (83%) | Đoán được mà không cần biết bài |

## 2. Các hướng đã tranh luận

| Hướng | Lý do ủng hộ | Phản biện | Quyết định |
|---|---|---|---|
| Mô hình học sinh BKT / DKT / IRT | Chuẩn trong nghiên cứu | Cần nhiều học sinh trả lời cùng câu để hiệu chỉnh; ta có 174 câu và không gom dữ liệu cá nhân | Không làm |
| Chia nhánh bài học theo trình độ | "Đúng sức" từng em | Dán nhãn học sinh, vỡ nhịp lớp học chung, nhân đôi nội dung phải thẩm định | Không làm; thay bằng hỗ trợ theo từng câu sai |
| Theo "phong cách học" (nghe, nhìn…) | Dễ hiểu, hay được yêu cầu | Các tổng quan nghiên cứu không tìm thấy bằng chứng là có hiệu quả | Không làm |
| AI tự sinh câu hỏi | Hết cảnh thiếu câu | Sai sử liệu, cần mạng, trái quy tắc chỉ dùng nội dung có nguồn | Không làm |
| Suy điểm yếu lan theo Knowledge Graph | Có sẵn 214 cạnh `caused_by` | 213/214 cạnh chỉ nối mục n với mục n-1: đó là thứ tự trong sách, không phải kiến thức nền | Chưa làm, chờ đồ thị do người soạn |
| Sửa lịch ôn cho đúng | Nền của mọi thứ khác | Học sinh không thấy ngay | **Làm** |
| Khép vòng sai → xem lại → làm lại | Tác động trực tiếp lúc em đang sai | Phiên dài thêm vài câu | **Làm** |
| Hỏi mức tự tin cho mọi câu | Tách được đoán và biết | Thêm một lần bấm mỗi câu | **Làm bản nhẹ**: nút "Em đoán câu này", chỉ hiện khi đúng |

## 3. Cách hoạt động

- **Lịch ôn**: FSRS-5 với trọng số mặc định đã công bố ([công thức](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)), bỏ phần cộng thêm khi ôn lại trong ngày. Sai: khoảng 10 giờ. Đúng nhưng đoán: khoảng 1 ngày. Đúng: khoảng 3 ngày, rồi giãn dần. Không dùng mức "Easy" cho câu trắc nghiệm.
- **Chọn câu** (`generateQuickReviewSession`), theo thứ tự: câu đến hạn (quên nhiều nhất trước) → câu mới từ **bài đã học** (tối đa một câu Atlas nếu ôn cả hai môn) → câu ôn sớm đã nghỉ ít nhất 12 giờ. Mỗi bài tối đa hai câu khi còn bài khác. Hết câu đáng hỏi thì báo "Hôm nay em ôn xong rồi".
- **Bài đã học** (`studiedLessonIds`): đã xem quá đoạn mở đầu, đã trả lời câu hỏi, hoặc đã ôn. Chưa học bài nào thì lấy bài mà trang chủ đang gợi ý.
- **Khi sai**: trong bài học có nút mở đúng đoạn; trong Ôn luyện thì câu đó được hỏi lại một lần ở cuối phiên, không tính điểm và không gửi cho giáo viên.
- **Luyện đề**: câu trắc nghiệm đã trả lời cũng cập nhật lịch ôn; câu bỏ trống thì không.
- **Mức nắm bài**: một câu chỉ được tính trọn khi độ ổn định đạt 7 ngày, tức là nhớ đúng ở ít nhất hai ngày khác nhau. Trước đây trả lời đúng một lượt là "Vững".
- **Thứ tự đáp án** được đổi mỗi lần ôn và trong đề luyện. Trong bài học vẫn giữ nguyên để cả lớp nói chung về một câu.

Mọi dữ liệu nằm trên máy học sinh, không có danh tính. Cờ `enableAdaptiveReview` vẫn tắt được toàn bộ.

## 4. Bằng chứng và giới hạn

So engine cũ và mới trên 60 học sinh **mô phỏng**, cùng số câu mỗi ngày. Trí nhớ của học sinh mô phỏng theo ACT-R (khác công thức của engine). Xác suất nhớ trung bình của các câu thuộc bài đã dạy, 3 ngày sau khi kết thúc:

| Kịch bản | Cũ | Mới | Câu hỏi bài chưa học (cũ → mới) |
|---|---|---|---|
| 45 ngày, 5 câu/ngày | 0,11 | 0,27 | 69 → 0 |
| 70 ngày, 8 câu/ngày | 0,10 | 0,26 | 87 → 0 |
| 70 ngày, 15 câu/ngày | 0,12 | 0,41 | 167 → 0 |

Đây là mô phỏng: nó cho biết hướng, không cho biết mức cải thiện trên học sinh thật. Script chạy một lần, không lưu trong repo.

## 5. Việc tiếp theo, theo thứ tự tác động

1. **Viết lại đáp án nhiễu.** 144/174 câu có đáp án đúng dài nhất, nên câu trả lời đúng chưa chắc là biết bài. Không thuật toán nào sửa được dữ liệu đầu vào này; cần người am hiểu sử duyệt từng câu.
2. **Thêm câu hỏi khác cho cùng một ý** (hiện khoảng 5–6 câu mỗi bài), để ôn kiến thức chứ không thuộc lòng một câu.
3. **Đo trên học sinh thật**: tỉ lệ đúng ở lần đầu của các câu đến hạn, mục tiêu khoảng 90%. Lệch xa thì chỉnh lịch.
4. **Bám ngày kiểm tra**: ưu tiên những bài sẽ thi khi gần đến ngày em đã đặt.
