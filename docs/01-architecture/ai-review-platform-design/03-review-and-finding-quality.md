# Review Orchestration và Finding Quality

## Orchestrator

Giữ orchestration xác định trước trong Python. Review strategy chọn reviewer theo loại thay đổi, giới hạn concurrency, thời gian, tool calls và token. Logic và security là hai góc review ưu tiên. Quality chỉ báo vấn đề có tác động thực tế.

Cho phép reviewer dùng repository tools để điều tra thêm khi thiếu bằng chứng. Không cần tạo agent riêng cho từng bước xử lý.

## Pipeline finding

```mermaid
flowchart LR
    R[Raw findings] --> S[Schema validation]
    S --> E[Evidence validation]
    E --> D[Deduplication]
    D --> G[Quality grading]
    G --> P[Policy gate]
    P --> O[Publish / human review / suppress]
```

- Kiểm tra schema và evidence với source đúng SHA.
- Cho phép caller ngoài diff hoặc dòng không đổi trong file đã đổi khi evidence đã được truy xuất và liên kết được với thay đổi.
- Dedup bằng fingerprint dựa trên nguyên nhân, symbol và category. Sau đó thử semantic dedup khi có dữ liệu đánh giá.
- Grader đánh giá tính đúng, liên quan PR và khả năng hành động. Confidence do model tự khai báo chỉ là một tín hiệu.
- Finding thiếu evidence cần kiểm tra thủ công. Finding critical chưa xác minh phải được đánh dấu rõ.
- Không tự động approve hoặc merge trong giai đoạn đầu.

## Module đề xuất

`orchestration/review_orchestrator.py`, `review_strategy.py`, `execution_limits.py` và `findings/evidence_validator.py`, `deduplicator.py`, `quality_grader.py`, `policy_gate.py`.

## Feedback

Lưu accepted, dismissed, fixed, false positive và duplicate theo finding. Phân biệt feedback chủ động với trạng thái suy luận từ thay đổi code.
