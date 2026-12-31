# CodeRabbit Architecture Notes (Public References)

> Cập nhật: 2026-12-30  
> Nguồn tham khảo: docs + blog public của CodeRabbit

## 1) Kết luận nhanh

CodeRabbit không đi theo hướng “1 prompt review diff”. Theo tài liệu public, họ xây một hệ nhiều lớp:

- **Context engineering** (repo + issue + PR history + code graph + rule/team memory),
- **Hybrid analysis** (AI + nhiều static analyzers),
- **Verification/risk gating** trước khi approve,
- **Mở rộng từ PR review sang runtime verify + continuous security + chat agent (Slack/Discord)**.

## 2) Mô hình hoạt động (6 giai đoạn)

### Giai đoạn 1: PR Intake + Context Assembly

- Nhận PR/commit và chạy review incremental.
- Thu context từ diff, repository, linked issues, PR history, rules/guidelines, learnings.
- Theo blog, mỗi review có tỷ lệ context cao (code:context ~1:1).

Nguồn:  
- https://docs.coderabbit.ai/guides/code-review-overview  
- https://www.coderabbit.ai/blog/context-engineering-ai-code-reviews  
- https://www.coderabbit.ai/blog/the-art-and-science-of-context-engineering

### Giai đoạn 2: Code Graph + Tool Signals

- Dùng code graph để hiểu quan hệ symbol/dependency.
- Kết hợp tool findings (linters/SAST) làm tín hiệu bổ sung cho review model.

Nguồn:  
- https://docs.coderabbit.ai/guides/code-review-overview  
- https://docs.coderabbit.ai/overview/architecture  
- https://www.coderabbit.ai/blog/context-engineering-ai-code-reviews

### Giai đoạn 3: AI Review + Finding Classification

- Sinh review comments theo category/severity (security, correctness, performance, maintainability…).
- Review cập nhật liên tục theo push mới; comments có thể được tự resolve nếu đã fix.

Nguồn:  
- https://docs.coderabbit.ai/guides/code-review-overview

### Giai đoạn 4: Verification & Formal Checks

- Một số finding có thể được kiểm chứng bằng formal methods (TLA+, SMT, Lean, Quint).
- Formal check là bằng chứng hỗ trợ finding, **không tự quyết định merge**.

Nguồn:  
- https://docs.coderabbit.ai/pr-reviews/formal-verification

### Giai đoạn 5: Merge Risk + Approval Policy

- Tính **Merge Risk** (Minimal/Low/Moderate/High/Critical) cho toàn PR.
- Auto-approval dựa trên điều kiện: review hoàn tất, thread bắt buộc đã resolve, pre-merge checks, risk limit, override theo team/path.

Nguồn:  
- https://docs.coderabbit.ai/pr-reviews/merge-risk  
- https://docs.coderabbit.ai/pr-reviews/automatic-approvals  
- https://www.coderabbit.ai/blog/not-every-pull-request-needs-a-human

### Giai đoạn 6: Beyond Diff (Runtime + Security + Agent Surfaces)

- **Verify**: chạy app trong sandbox, tạo scenario từ diff, báo bugs/blockers kèm evidence (screenshot/video).
- **Secure**: Deep Scan + blast radius + architecture review + delta scans.
- **Slack Agent**: investigation/plan/act trong chat với scope governance, knowledge base, thread-level audit.

Nguồn:  
- https://docs.coderabbit.ai/verify/index  
- https://docs.coderabbit.ai/security/index  
- https://docs.coderabbit.ai/overview/slack-agent

## 3) So sánh nhanh với Smart Context pipeline

| Thành phần | Smart Context (video/mvp) | CodeRabbit (public docs/blog) |
|---|---|---|
| Input chính | Git diff | PR + context đa nguồn |
| Quan hệ code | AST + call graph | Code graph + symbol/dependency analysis |
| Tooling | Có thể chưa có | Hybrid AI + nhiều static tools |
| Gating | Chủ yếu finding list | Merge risk + pre-merge checks + approval policy |
| Bằng chứng runtime | Chưa có | Verify (sandbox + artifact) |
| Vòng đời security | Chưa có | PR security + Deep Scan + blast radius |

## 4) Đã xác nhận vs chưa xác nhận

### Đã xác nhận từ tài liệu public

- Có multi-layered pipeline (context + AI + tools + verification).
- Có Merge Risk và auto-approval theo policy/risk limit.
- Có formal verification cho một số finding.
- Có runtime verification (Verify) và security layer độc lập.
- Có scope-governed chat agent (Slack) với knowledge/sandbox/thread review.

### Chưa thể khẳng định

- Thuật toán nội bộ để gộp điểm từ AI + tool + formal checks thành risk score.
- Chi tiết model routing (model nào cho bước nào) trong từng mode.
- Tỷ lệ đóng góp chính xác của từng lớp vào recall/precision theo benchmark độc lập.

## 5) Bài học áp dụng cho dự án này

Nên áp dụng theo thứ tự:

1. **Smart Context first**  
   `Diff -> AST/Call Graph -> Impact Context -> LLM`
2. **Hybrid signals**  
   Thêm static checks làm bằng chứng hỗ trợ finding.
3. **Risk gating**  
   Thêm risk score + policy thay vì chỉ trả findings.
4. **Evidence layer**  
   Lưu evidence/repro/trace cho từng finding trước khi nghĩ tới auto-merge.
5. **Runtime verify sau**  
   Chỉ làm khi sandbox isolation và governance đủ mạnh.

One-line takeaway: CodeRabbit cho thấy lợi thế không nằm ở “model mạnh hơn”, mà ở **kiến trúc kiểm chứng nhiều lớp + governance để dám tự động hóa**.

