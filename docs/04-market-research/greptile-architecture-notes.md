# Greptile Architecture Notes (Public References)

> Cập nhật: 2026-12-29  
> Nguồn tham khảo: tài liệu public của Greptile

## 1) Kết luận nhanh

**Có. Greptile đi cùng nguyên lý Smart Context** (không review bằng diff-only, cũng không nạp full codebase mỗi lần), nhưng triển khai ở mức hệ thống lớn hơn với:

- **Codebase knowledge graph** để truy vấn ngữ cảnh theo quan hệ code.
- **Nhiều AI agents** chạy song song cho các góc review khác nhau.

## 2) Mô hình hoạt động (5 giai đoạn)

### Giai đoạn 1: Repository Indexing

Phân tích repo để xây graph gồm:

- files, functions, classes,
- function calls,
- imports/dependencies,
- quan hệ giữa các thành phần.

Graph được tái sử dụng ở các lần review sau.

Nguồn:  
- https://www.greptile.com/docs/how-greptile-works/graph-based-codebase-context

### Giai đoạn 2: Pull Request Analysis

Khi có PR mới:

1. đọc code changes,
2. xác định thành phần bị đổi,
3. truy vấn graph,
4. tìm functions/files liên quan,
5. gom context để review.

Đây chính là tinh thần Smart Context Retrieval.

Nguồn:  
- https://www.greptile.com/docs/how-greptile-works/graph-based-codebase-context

### Giai đoạn 3: Multi-Agent Review

Dùng nhiều agents song song để xem:

- logic bugs,
- security vulnerabilities,
- performance issues,
- cross-file inconsistencies,
- architectural problems.

Nguồn public xác nhận có parallel agents, nhưng không mô tả đầy đủ nội bộ từng agent.

Nguồn:  
- https://www.greptile.com/docs/code-review/key-features  
- https://www.greptile.com/?ref=devhunt

### Giai đoạn 4: Review Findings

Đầu ra gồm:

- review summary,
- inline PR comments,
- severity + confidence,
- suggested fixes.

Có thể chuyển findings sang coding agents để sửa.

Nguồn:  
- https://www.greptile.com/llms.txt

### Giai đoạn 5: Continuous Learning

Học từ:

- coding standards của repo,
- review comments,
- feedback của dev,
- suggestion được chấp nhận/bỏ qua.

Mục tiêu là giảm noise và cá nhân hóa theo team.

Nguồn:  
- https://www.greptile.com/docs/how-greptile-works/memory-and-learning

## 3) So sánh nhanh với pipeline Smart Context

| Thành phần | Smart Context (video/mvp) | Greptile (public docs) |
|---|---|---|
| Input | Git diff | Pull request |
| Quan hệ code | AST + call graph | Repository/codebase graph |
| Context retrieval | Impacted functions/files | Graph-based context retrieval |
| Review execution | 1 reviewer flow | Parallel multi-agent |
| Rule học theo team | Chưa có hoặc basic | Memory + learning loop |
| Output | Structured findings | Inline PR comments + severity/confidence |

## 4) Đã xác nhận vs chưa xác nhận

### Đã xác nhận từ tài liệu public

- Có repository graph/context indexing.
- Có theo dõi quan hệ function/class/dependency.
- Có cơ chế context-aware review.
- Có multi-agent/parallel review.

### Chưa thể khẳng định

- Parser AST cụ thể nào dùng bên dưới.
- Thuật toán contract-change detection có giống hoàn toàn pipeline demo hay không.
- Cách chính xác chia task giữa từng agent nội bộ.

## 5) Bài học áp dụng cho dự án này

Nên đi theo lộ trình 2 tầng:

1. **MVP trước:**  
   `Git Diff -> AST -> Call Graph -> Impact Analysis -> Context Builder -> LLM`
2. **Nâng cao sau:**  
   `Repository Indexing -> Codebase Graph -> Context Retrieval -> Multi-Agent -> Feedback Learning`

Điểm quan trọng: tối ưu bằng **đúng ngữ cảnh** thay vì ném full repo vào LLM mỗi lần.

