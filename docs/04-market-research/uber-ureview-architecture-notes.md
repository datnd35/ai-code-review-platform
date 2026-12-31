# uReview: Kiến trúc AI Code Review của Uber

> Cập nhật: 2026-12-29  
> Nguồn chính: https://www.uber.com/pe/en/blog/ureview/

## 1) Kết luận nhanh

uReview có hướng tiếp cận khác Greptile:

- **Greptile** nhấn mạnh graph-based context trên toàn codebase.
- **uReview** nhấn mạnh **multi-stage review** + **quality filtering** + **continuous evaluation**.

Mục tiêu không chỉ là tìm lỗi, mà là bảo đảm comment AI **đúng, hữu ích, đáng tin cậy** trước khi gửi cho developer.

## 2) Pipeline uReview (theo công bố 2025)

### Giai đoạn 1: Ingestion & Preprocessing

- Nhận code changes từ hệ thống code review.
- Bỏ qua generated/config/low-value files.
- Thu thập context như function, class, imports.

### Giai đoạn 2: Comment Generation

- Dùng nhiều AI assistants chuyên biệt để đề xuất issues.

### Giai đoạn 3: Quality Grading

- Một LLM khác chấm chất lượng từng comment.
- Gán confidence score.
- Loại comment confidence thấp.

### Giai đoạn 4: Filtering & Deduplication

- Loại comment trùng lặp (semantic dedup).
- Lọc theo category và mức hữu ích thực tế.

### Giai đoạn 5: Comment Delivery

- Đăng inline comments lên platform review.

### Giai đoạn 6: Feedback & Evaluation

- Thu feedback từ developer.
- Theo dõi comment nào được xử lý/chấp nhận.
- Cải thiện prompts/models/rules theo vòng lặp.

Điểm quan trọng: LLM không đẩy thẳng mọi phát hiện lên PR; comment phải qua grading + filtering.

## 3) Tổ chức assistants

Theo bài viết công khai:

| Assistant | Nhiệm vụ chính |
|---|---|
| Standard Assistant | Logic bugs, correctness, exception handling |
| Best Practices Assistant | Coding conventions và internal standards |
| AppSec Assistant | Application security vulnerabilities |

Mỗi assistant có thể dùng prompt/context/rubric riêng.

## 4) uReview có dùng Smart Context không?

**Có dùng context code**, nhưng từ nguồn public chưa thể khẳng định uReview dùng đúng pipeline AST + Call Graph giống demo Smart Context.

### Đã xác nhận

- Hệ thống lấy surrounding code context.
- Dùng function/class/import context cho assistants.

### Chưa thể khẳng định

- Parser/graph cụ thể bên trong.
- Thuật toán contract-change detection chi tiết.
- Cơ chế impact analysis dạng call graph đầy đủ.

## 5) Điểm mạnh đáng học nhất: Quality Filtering

uReview tập trung xử lý:

1. **False positives** (comment sai),
2. **Low-value true positives** (đúng nhưng ít giá trị cho PR hiện tại).

Các kỹ thuật nổi bật:

- LLM grader riêng cho comment quality.
- Confidence threshold theo assistant/ngôn ngữ/loại lỗi.
- Semantic similarity để deduplicate.
- Category filtering theo feedback thực tế.

## 6) Số liệu được Uber công bố (self-reported)

| Chỉ số | Giá trị |
|---|---|
| Code changes | ~65,000 diffs/tuần |
| Coverage | >90% |
| Comments được đánh giá hữu ích | ~75% |
| Comments được xử lý | >65% |
| Median review time | ~4 phút |
| Thời gian tiết kiệm ước tính | ~1,500 giờ/tuần |

Lưu ý: đây là số liệu Uber tự báo cáo, không phải benchmark độc lập giữa nhiều sản phẩm.

## 7) So sánh nhanh: Greptile vs uReview

| Tiêu chí | Greptile | Uber uReview |
|---|---|---|
| Trọng tâm kiến trúc | Codebase graph/context retrieval | Multi-stage prompt chaining + quality grading |
| Cách review | Parallel agents | Specialized assistants + grader |
| Kiểm soát chất lượng | High-signal filtering | LLM grading + filtering + dedup |
| Điểm mạnh | Phân tích tác động xuyên codebase | Giảm false positives, tăng độ tin cậy đầu ra |

Nguồn Greptile để đối chiếu:
- https://www.greptile.com/docs/how-greptile-works/graph-based-codebase-context

## 8) Gợi ý áp dụng cho MVP của dự án này

Nên kết hợp:

1. **Smart Context** (Diff -> AST -> Call Graph -> Impact -> Context Builder),
2. **Quality Control kiểu Uber** (Review Agent + Grader Agent + confidence filtering).

Lộ trình thực tế cho MVP:

- Bắt đầu với 1 Review Agent + 1 Grader Agent.
- Chỉ publish finding có confidence vượt ngưỡng.
- Thêm dedup đơn giản trước, semantic dedup sau.
- Ghi feedback dev để tuning dần rubric/prompt.

## 9) One-line takeaway

Greptile cho bài học về **context retrieval theo quan hệ code**; uReview cho bài học về **quality gating trước khi gửi comment**.  
MVP hiệu quả nên ghép cả hai: **đúng ngữ cảnh + lọc chất lượng**.

