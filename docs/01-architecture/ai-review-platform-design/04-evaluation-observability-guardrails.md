# Evaluation, Observability và Guardrails

## Observability

Tận dụng `review_executions`, `review_execution_steps` và `review_execution_events`. Ghi run/trace ID, model và prompt version, context strategy, tool calls, retry, latency, token input/output và chi phí ước tính.

Không ghi toàn bộ prompt, source hoặc secrets vào log. Usage không được provider cung cấp cần hiển thị là chưa biết.

## Evaluation

Bắt đầu với khoảng 20–30 PR có nhãn được kiểm chứng, gồm lỗi logic, security, cross-file, PR không có lỗi và thay đổi tương thích.

So sánh Diff Only, Full Context trên fixture nhỏ và Smart Context. Đo precision, recall, false positives/PR, evidence validity, token, latency, cost và độ ổn định qua nhiều lần chạy. Lưu dataset version, model, prompt và strategy để tái lập kết quả.

## Guardrails

- Repository read-only, kiểm tra path và giới hạn kích thước file.
- Redact secrets và giới hạn output của tool.
- Giới hạn số lần gọi model/tool, timeout và ngân sách token.
- Hủy được job và ghi lý do partial hoặc failed.
- Xem nội dung repo và comment là dữ liệu không đáng tin cậy.
- Không chạy code từ PR trong worker chính. Runtime verification cần sandbox độc lập.
