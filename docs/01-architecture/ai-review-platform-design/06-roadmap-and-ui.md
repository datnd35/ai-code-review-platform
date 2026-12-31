# Lộ trình triển khai và UI

## Giai đoạn 1 — Nền tảng và baseline

1. Đưa related context vào prompt.
2. Chuẩn hóa provenance và validator cho evidence ngoài diff.
3. Test đường chạy repo_root, fixture calculator/order và caller cùng file ngoài dòng đổi.
4. Tạo evaluation runner, telemetry và giới hạn thực thi.

Tiêu chí hoàn thành là tìm và lưu đúng vị trí lỗi cross-file, có số liệu baseline.

## Giai đoạn 2 — Smart Context Python

1. AST extractor và so sánh signature base/head.
2. Resolve imports, aliases và reference index.
3. Impact depth 1, ranking, token budget và cache theo SHA.
4. So sánh precision, recall và chi phí với baseline.

## Giai đoạn 3 — Quality pipeline

Thêm dedup, grading, policy gate và feedback. Theo dõi recall khi giảm nhiễu. Chuyển finding chưa đủ evidence sang kiểm tra thủ công.

## Giai đoạn 4 — Orchestration

Chạy reviewer song song có giới hạn, bổ sung job claim, retry, cancellation và model routing khi benchmark chứng minh lợi ích.

## Giai đoạn 5 — Mở rộng

Thêm JS/TS/Vue analyzer, rules theo path, memory từ feedback và incremental indexing. Chỉ triển khai runtime verification khi sandbox có cơ chế cô lập phù hợp.

## Mapping UI

| Màn hình | Capability |
|---|---|
| Code Review | PR inbox, finding và execution |
| Security | Security findings và policy |
| Review Workflow | Cấu hình runtime và trace |
| Memory | Rules và feedback đã kiểm chứng |
| Knowledge Base | Symbol index, relationships và context preview |
| Analytics | Quality, cost và latency |
| Settings | Provider, policy và budget |

Canvas chỉ nên cho phép cấu hình các bước runtime thực sự hỗ trợ. Tránh triển khai auto-merge, swarm hoặc graph database trước khi có số liệu đánh giá.
