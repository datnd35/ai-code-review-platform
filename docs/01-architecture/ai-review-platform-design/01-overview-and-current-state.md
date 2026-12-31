# Tổng quan và hiện trạng

## Hướng kiến trúc

Giữ backend dạng modular monolith và Python AI engine, với worker xử lý review riêng. Kết hợp context theo quan hệ code của Greptile, tín hiệu công cụ và evidence của CodeRabbit, cùng lọc chất lượng và feedback theo hướng uReview.

## Luồng mục tiêu

```mermaid
flowchart TD
    PR[GitHub PR] --> API[Backend API]
    API --> JOB[Review job]
    JOB --> W[Worker]
    W --> S[Snapshot base và head]
    S --> C[Smart Context]
    C --> O[Review Orchestrator]
    O --> R[Logic / Security / Static analysis]
    R --> Q[Evidence, dedup, grading, policy]
    Q --> DB[Finding storage]
    DB --> UI[Review summary và PR comments]
    UI --> F[Feedback]
    F --> E[Evaluation]
    W --> T[Telemetry]
    O --> T
    Q --> T
```

## Hiện trạng

| Thành phần | Hiện trạng | Hướng phát triển |
|---|---|---|
| Backend | FastAPI, SQLAlchemy, PostgreSQL | Giữ, bổ sung atomic job claim |
| Worker | Polling review pending | Lease, retry, idempotency |
| GitHub | Diff và snapshot theo head SHA | Bổ sung base revision và kiểm tra tính nhất quán |
| AI | Provider tương thích OpenAI, tool calling | Giới hạn ngân sách, timeout và audit |
| Reviewer | Logic, security, quality chạy tuần tự | Ưu tiên logic và security |
| Context | Diff và budget ký tự | AST, reference index và impact |
| Validator | Evidence khớp dòng added, dedup theo title | Hỗ trợ evidence ngoài diff có provenance |
| Observability | Execution, step, event, token | Bổ sung cost, phiên bản và guardrails |
| Evaluation | Có unit test | Thêm dataset và runner đo chất lượng |
| Memory | Khung dữ liệu | Bổ sung feedback trước |

## Các khoảng trống đã đối chiếu

- Backend đã tải snapshot head SHA và truyền `repo_root` trong [review_runner.py](../../../backend/app/services/review_runner.py).
- [Prompt](../../../ai-agent-engine/src/agent_engine/reviewers/prompts.py) chưa đưa related context vào prompt.
- [Validator](../../../ai-agent-engine/src/agent_engine/validators/review_validator.py) chỉ chấp nhận dòng added có evidence khớp diff.
- [ReviewAgent](../../../ai-agent-engine/src/agent_engine/agents/review_agent.py) đã có vòng gọi tool có giới hạn, ba reviewer chạy tuần tự.
- Canvas workflow cần phản ánh các bước runtime thực sự hỗ trợ.

Các nhận định dựa trên đọc code, chưa chạy benchmark hoặc xác minh end-to-end.
