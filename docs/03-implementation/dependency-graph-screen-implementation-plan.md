# Dependency Graph Screen – Implementation Plan

> Phạm vi: biến màn hình Dependency Graph hiện tại từ prototype tĩnh thành màn hình phản ánh workflow review và kết quả thực thi thật.
> Tham chiếu UI: ảnh `localhost:4200/dependency-graph` do người dùng cung cấp, theo cách trình bày graph và diff của OneDev.

## Implementation status

- [x] Phase 1: versioned workflow definition, typed backend/Angular DTOs, and `GET /api/v1/review-workflows/default` are implemented.
- [x] Phase 2: worker/engine node lifecycle, per-attempt persistence, retry isolation and execution detail API are implemented.
- [ ] Phase 3: frontend now loads the real definition/execution and polls/paginates events; API authorization still needs the app's caller identity model.
- The graph and API contract are documented in `docs/03-implementation/review-workflow-contract-v1.md`.

## 1. Mục tiêu

Màn hình giúp người dùng hiểu một PR review đi qua những bước nào, bước nào đang chạy/đã xong/thất bại, các reviewer nào chạy song song, và xem log/metrics của từng bước.

Màn hình phải phản ánh cùng một execution với trạng thái review trong Pull Requests, Review History và Code Review Workspace. Không hiển thị trạng thái hoàn tất hoặc số liệu mẫu như thể đó là dữ liệu thật.

## 2. Hiện trạng và phụ thuộc

- `frontend/angular-app/src/app/features/dependency-graph/pages/dependency-graph-page/` đã có UI gần với ảnh: graph canvas, bộ lọc Full graph / AI reviewers / System nodes, node inspector và execution timeline.
- Trước khi Phase 3 được nối, component khai báo node/edge/status, metrics và timeline trực tiếp, còn `runDemo()` chuyển sang success ngay lập tức. Phase 3 thay phần này bằng workflow/execution service; chỉ còn layout và cách trình bày trong component.
- `frontend/angular-app/src/app/features/review-pipeline/` có loại dữ liệu workflow, graph editor, node results và timeline, nhưng `ReviewPipelineService.executePipeline()` hiện chạy mô phỏng bằng timer và lưu workflow trong localStorage. Đây là workflow builder/prototype, chưa phải nguồn trạng thái runtime của review thật.
- Backend `POST /api/v1/code-reviews` tạo review và execution attempt pending. Worker/review runner cập nhật execution, node steps và events trong lúc chạy; `GET /api/v1/code-reviews/{review_id}/execution` trả attempt mới nhất (hoặc attempt chỉ định).
- Dependency Graph UI đã nạp definition/execution thật, chạy review của PR đang chọn, poll khi đang chạy và phân trang events; quyền truy cập caller còn chờ auth model.
- Phase 1 khóa definition v1 theo source runtime: reviewers chạy tuần tự (Logic → Security → Quality), repository snapshot có thể không khả dụng và khi đó review tiếp tục với diff, tool calls là loop do model quyết định, và worker hiện không publish GitHub comments. Graph runtime không nên mô tả ba reviewer chạy song song như prototype.

## 3. Phạm vi UI theo ảnh

1. **Header**: tiêu đề, trạng thái lần chạy gần nhất, nút xem/ẩn chi tiết và nút chạy review.
2. **Summary strip**: tổng node, connection, node hoàn tất, reviewer chạy song song và thông tin PR/run gần nhất.
3. **View controls**: Full graph, AI reviewers, System nodes; legend cho completed, not run, conditional route.
4. **Graph canvas**: node và edge theo workflow; thể hiện nhánh song song, nhánh điều kiện, node đang chạy/lỗi và trạng thái selected.
5. **Node inspector**: mô tả, trạng thái, thời lượng, model, trách nhiệm, input/output connection; có thể mở execution details.
6. **Execution timeline**: thứ tự sự kiện thực tế, thời điểm, thời lượng, token usage và lỗi nếu có.

## 4. Thiết kế dữ liệu và API

### 4.1 Workflow definition

Định nghĩa workflow dùng chung giữa runtime và frontend, gồm:

- `workflow_id`, `version`, `name`.
- `nodes[]`: `id`, `type`, `category`, `name`, `description`, `config_summary`, `parallel_group` (nullable), `conditional` (nullable).
- `edges[]`: `source_id`, `target_id`, `label`, `condition` (nullable).
- Node/edge IDs ổn định, không dựa vào thứ tự hiển thị hoặc vị trí canvas.

Ban đầu có thể cung cấp graph mặc định từ backend hoặc một catalog versioned dùng chung; không duy trì một graph hard-code độc lập chỉ trong component. Vị trí x/y có thể là metadata riêng của UI nếu runtime không cần biết layout.

### 4.2 Execution data

Mỗi lần review cần trả về:

- Review/execution ID, PR ID/number/title, head SHA, status, thời điểm bắt đầu/kết thúc, tổng duration, token usage và summary.
- Kết quả theo node: `node_id`, status (`pending`, `running`, `success`, `failed`, `skipped`), start/end time, duration, token usage, summary, error message.
- Log/event theo thời gian, gắn với `node_id` khi xác định được.
- Trạng thái edge/nhánh để phân biệt đường đã chạy, chưa chạy và điều kiện không thỏa.

Đề xuất bổ sung bảng `review_execution_steps` (hoặc tên tương đương) có khóa ngoại tới `code_reviews`, `node_id`, status, timing, usage, summary/error và metadata JSON có giới hạn. Giữ `CodeReview` làm nguồn trạng thái tổng thể; không nhân đôi danh sách findings vào execution-step records.

### 4.3 API đề xuất

- `GET /api/v1/review-workflows/default`: workflow definition/version dùng để vẽ graph.
- Tái sử dụng `POST /api/v1/code-reviews` để tạo review; trả về `review_id` như hiện tại.
- `GET /api/v1/code-reviews/{review_id}/execution`: summary, node results, logs/events và trạng thái conditional routes.
- Khi review đang chạy, frontend polling endpoint execution với interval có giới hạn; cân nhắc SSE/WebSocket sau nếu polling không đủ mượt.
- `GET /api/v1/code-reviews/latest-execution?pull_request_id=...` (hoặc dùng endpoint review history hiện có nếu đã có cùng contract) để lấy trạng thái chạy gần nhất.

API phải kiểm tra review thuộc pull request/repository người dùng được phép truy cập. Khi chưa có execution, trả trạng thái `idle`/`not_started` và không tạo dữ liệu giả.

## 5. Kế hoạch triển khai

### Phase 1 – Khóa workflow definition và contract

- Đối chiếu graph prototype với `ai-agent-engine` workflow thực tế và review runner/backend worker.
- Chốt danh sách node thực sự được thực thi, thứ tự, nhóm song song và các nhánh điều kiện.
- Tạo typed DTO/schema cho workflow definition, execution summary, node result và event.
- Quyết định versioning và cách biểu diễn node không áp dụng cho một review cụ thể.

**Deliverable:** graph definition chính thức và API contract được tài liệu hóa.

### Phase 2 – Ghi nhận tiến trình theo node (implemented)

- [x] Mở rộng review lifecycle để ghi trạng thái `pending`, `running`, `completed`, `partial`, `failed`, `skipped` hoặc `not_applicable` cho mỗi node.
- [x] Ghi timing, usage, summary/error từ worker/engine tại nơi node thực thi; không suy ra duration từ UI.
- [x] Lưu trạng thái tổng thể và lỗi; retry dùng execution ID/attempt riêng.
- [x] Thêm migration và service cho execution, execution-step và event records.
- [x] Cho phép truy vấn execution thật qua `GET /api/v1/code-reviews/{review_id}/execution`; `?attempt=N` lấy lần chạy cũ.

**Deliverable:** review có thể truy vấn execution thật sau khi worker chạy hoặc thất bại.

### Phase 3 – Hoàn thiện và nối execution API

- [x] Endpoint workflow definition và execution detail đã được thêm.
- [x] Serialize node results theo node IDs của workflow definition, kể cả node pending/skipped.
- [x] Trả logs/events theo thứ tự thời gian, phân trang cursor với giới hạn 1–500 events mỗi lần đọc.
- [x] UI hiển thị trạng thái chưa có execution, pending/running, completed/partial/failed, polling và timeline có phân trang.
- [ ] Khóa quyền truy cập theo danh tính caller sau khi xác định auth model; backend hiện chưa có current-user dependency hoặc login/session.

**Deliverable:** frontend nhận đủ graph, metrics và timeline từ backend.

### Phase 4 – Nối Dependency Graph UI (data wiring implemented)

- [x] Tách definition khỏi component; thay node/edge, PR, metrics và timeline hard-code bằng backend service state.
- [x] Vẽ edge từ `source_id`/`target_id`; giữ chọn node, inspector và filter.
- [x] Map node status sang màu/icon, bao gồm running, failed, partial, skipped và conditional route.
- [x] Summary strip lấy counts/token usage/duration từ execution payload.
- [x] Nút Run review chạy trên PR đang chọn; yêu cầu chọn PR khi chưa có context.
- [x] Poll khi status `pending`/`running`, dừng ở trạng thái cuối; retry thủ công khi API lỗi.
- [x] Timeline dùng events có cursor pagination; click event chọn node tương ứng.
- [x] Canvas scroll được; inspector chuyển sang layout hẹp trên màn hình nhỏ.

**Deliverable:** UI trong ảnh hoạt động bằng dữ liệu của review thật, vẫn giữ khả năng lọc và inspect node.

### Phase 5 – Quan sát, lỗi và độ bền

- [x] Hiển thị thời điểm worker cập nhật execution gần nhất và thời điểm UI kiểm tra; đánh dấu stale khi execution đang chạy không có cập nhật quá 30 giây hoặc API/pagination lỗi, kèm nút retry.
- [x] Có trạng thái loading, PR chưa có execution, timeline rỗng, partial/failed và workflow version không tương thích.
- [x] Chỉ hiển thị token/model khi provider có usage; fallback rule-based và provider thiếu usage được biểu diễn bằng `—`, không tổng hợp số ước lượng.
- [x] Cắt event message ở 1,200 ký tự mỗi record và đánh dấu phần bị cắt; có link Review History, và link Langfuse chỉ khi execution thật có trace ID cùng URL cấu hình.

**Deliverable:** Dependency Graph nêu rõ độ mới, trạng thái lỗi và giới hạn của dữ liệu execution; trace ID không được tự tạo nếu instrumentation chưa cung cấp.

## 6. Khu vực code dự kiến

- Frontend page/service/model: `frontend/angular-app/src/app/features/dependency-graph/`.
- Review lifecycle và persistence: `backend/app/models/code_review.py`, migration mới, backend service/worker hiện có.
- API: `backend/app/api/v1/endpoints/` và `backend/app/schemas/`.
- Engine runtime events: `ai-agent-engine/src/agent_engine/workflows/`, runner/reviewer orchestration và contract tích hợp backend.
- Tài liệu trạng thái phase AI: `docs/03-implementation/ai-engine/implementation-status-and-roadmap.md` sau khi các phase được triển khai.

Không biến `ReviewPipelineService` thành nguồn execution thật khi nó vẫn mô phỏng timer/localStorage. Có thể tái sử dụng kiểu dữ liệu hoặc UI graph patterns sau khi thống nhất IDs/contracts.

## 7. Kiểm thử và tiêu chí nghiệm thu

- Unit test workflow DTO mapping, node/edge status mapping và conditional branches.
- Backend tests cho ghi nhận node lifecycle, truy vấn execution, authorization, review chưa chạy, chạy dở và failed.
- Frontend tests cho graph rendering, filters, selected node inspector, timeline selection, loading/empty/error states và polling dừng đúng lúc.
- Integration test tạo review, worker ghi ít nhất một node lifecycle, endpoint trả execution khớp workflow definition.
- Nghiệm thu thủ công: chạy một PR thật và xác nhận node status, số findings, duration/token usage (nếu có), timeline và PR metadata đều khớp Review History/Langfuse.

### Definition of Done

- [ ] Không còn số PR, metrics, node statuses hoặc timeline giả được trình bày là dữ liệu thật.
- [ ] Graph definition phản ánh node/edge của workflow runtime có version.
- [ ] Mỗi execution có trạng thái và node-level timing/result có thể truy vấn.
- [ ] Nút Run review tạo execution thật qua flow review của ứng dụng.
- [ ] Node inspector, filters, parallel branches, conditional route và timeline dùng cùng execution ID.
- [ ] Loading, empty, running, partial, success, failed và API error đều có UI rõ ràng.

## 8. Rủi ro và quyết định cần lưu ý

- **Workflow runtime khác prototype:** khóa graph definition trước khi nối UI; nếu không, màn hình sẽ tiếp tục mô tả sai pipeline.
- **Không có hook theo node:** thêm event hook ở orchestration/worker thay vì giả lập tiến trình trên client.
- **Retries tạo event trùng:** gắn event với execution và attempt; xác định cách trình bày lần retry.
- **Parallel reviewers:** lưu timestamp riêng từng node, không ép thành chuỗi tuần tự giả.
- **Thông tin nhạy cảm trong log:** sanitize token, prompt nhạy cảm và repository content trước khi lưu/hiển thị.
- **Polling tải cao:** dùng backoff/interval có giới hạn; chỉ chuyển sang push transport khi có nhu cầu rõ.
- **Thiếu provider usage/trace:** hiển thị giá trị chưa có là chưa có; liên kết Langfuse chỉ khi backend lưu trace ID đáng tin cậy.
