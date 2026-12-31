# Market Research Notes – AI Code Review

Folder này lưu các note tham khảo từ tài liệu public của các sản phẩm AI code review trên thị trường.

Mục tiêu:

- Học kiến trúc/ý tưởng có thể áp dụng cho roadmap của dự án.
- So sánh với hướng Smart Context hiện tại.
- Tách rõ phần **đã xác nhận từ tài liệu chính thức** và phần **suy luận/chưa công bố**.

Nguyên tắc ghi chú:

1. Ưu tiên nguồn chính thức (docs/blog của sản phẩm).
2. Với điểm chưa xác nhận, ghi rõ là "chưa thể khẳng định".
3. Mỗi note nên có:
   - kiến trúc tổng quan,
   - điểm giống/khác với project,
   - gợi ý áp dụng cho MVP.

## Danh sách note hiện có

- `greptile-architecture-notes.md`: phân tích Greptile theo hướng graph-based context + multi-agent review.
- `greptile-blog-code-review-agent.md`: tổng hợp Greptile Blog về code review agent (kiến trúc, lọc nhiễu, model routing, TREX, eval) kèm đối chiếu code và lộ trình đề xuất.
- `coderabbit-architecture-notes.md`: tổng hợp kiến trúc CodeRabbit từ docs/blog theo flow context -> review -> verification -> risk gating -> runtime/security.
- `coderabbit-agent-slack-notes.md`: CodeRabbit Agent for Slack (scope, knowledge base, sandbox, coding agent, automation) và các bài viết về code AI agent, kèm đề xuất áp dụng.
- `coderabbit-smart-context-video-notes.md`: video CodeRabbit so sánh Diff Only / Full Codebase / Smart Context, đối chiếu với code và Phase E.
- `uber-ureview-architecture-notes.md`: phân tích uReview của Uber theo hướng multi-stage prompt chaining + quality grading/filtering.
- `uber-ureview-post.md`: bài đăng tổng hợp về uReview (blog 2025 + talk 2026): kiến trúc, review stack, inner/outer loop, số liệu và bài học.

