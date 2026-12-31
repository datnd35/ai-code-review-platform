# Backend và mô hình dữ liệu

## Triển khai

Giữ FastAPI, SQLAlchemy, PostgreSQL, Python worker và AI engine package. Angular đọc dữ liệu qua API. Worker tải snapshot theo SHA và gọi engine, sau đó lưu kết quả và execution events.

```mermaid
flowchart LR
    UI[Angular] --> API[FastAPI]
    API --> DB[(PostgreSQL)]
    DB --> W[Review worker]
    W --> GH[GitHub adapter]
    W --> E[AI engine]
    E --> W
    W --> DB
```

## Job lifecycle

Worker hiện polling review pending. Khi chạy nhiều worker, bổ sung atomic claim bằng row locking, lease và retry có giới hạn. Dùng idempotency key theo repository, PR, SHA và cấu hình review để tránh xử lý trùng.

## Dữ liệu đề xuất

- CodeReview chứa các ReviewExecution. Execution chứa steps và events.
- Finding bổ sung evidence, source SHA, cause file/line, reviewer, fingerprint, quality status và confidence nếu có.
- Feedback lưu finding ID, actor, action, reason và timestamp.
- Evaluation run lưu dataset version, model version, prompt version, context strategy và kết quả.

Thêm migration theo từng capability. Giữ trạng thái partial khi snapshot hoặc provider thiếu dữ liệu. Không công bố kết quả chưa đủ bằng chứng như finding đã xác minh.

## Công nghệ

Cache index bằng filesystem hoặc PostgreSQL theo SHA trong giai đoạn đầu. Cân nhắc OpenTelemetry khi cần liên kết nhiều dịch vụ. Chưa cần graph database, Kafka hoặc microservice riêng cho từng reviewer.
