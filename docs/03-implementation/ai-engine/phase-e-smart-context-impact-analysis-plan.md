# Phase E – Smart Context & Impact Analysis Plan

> Cập nhật: 2026-12-29
> Phạm vi: `ai-agent-engine` (chính) + `backend` (truyền repo/base_sha)
> Nguồn ý tưởng: video *How AI Code Review Agents Work* (Diff Only vs Full Codebase vs Smart Context)

## 1) Mục tiêu

Giúp AI phát hiện lỗi **không nằm trực tiếp trong `git diff`**, ví dụ contract mismatch:

- `calculator.py`: `calculate_discount(price, rate)` được thêm tham số thứ ba.
- `order.py:44`: vẫn gọi `calculate_discount(price, rate)` → runtime error.
- Diff chỉ chứa `calculator.py`, nên LLM chỉ thấy "nguy cơ", không chỉ ra được `order.py:44`.

Nguyên lý cần áp dụng:

> Chất lượng AI review phụ thuộc vào việc đưa **đúng code context** cho LLM, không chỉ vào độ mạnh của model.

### So sánh 3 phương pháp

| Phương pháp | Cách hoạt động | Kết quả |
|---|---|---|
| Diff Only | Chỉ gửi git diff | Thấy nguy cơ, không xác định được caller |
| Full Codebase | Gửi toàn bộ source | Tìm thêm lỗi nhưng rất tốn token (~19.000 trong thử nghiệm) |
| **Smart Context** | Diff + code liên quan (callers, signature cũ/mới) | Chỉ đúng `order.py:44`, ít token hơn |

Hướng của dự án: **Smart Context**.

## 2) Pipeline mục tiêu

```text
Git Diff
  → AST Parser            (hàm/method nào bị sửa, signature cũ/mới) ví dụ: Tree-sitter
  → Call Graph            (ai gọi ai trong repo)
  → Contract Change Det.  (signature có đổi không)
  → Impact Analysis       (caller/file bị ảnh hưởng)
  → Context Builder       (diff + snippet liên quan, theo token budget)
  → LLM
  → Review Comments       (file, line, nguyên nhân, cách sửa)
```

```mermaid
flowchart LR
    D[Unified diff] --> P[parse_diff]
    P --> A[AST symbol extractor<br/>new + base version]
    A --> C[Contract change detector]
    A --> G[Call graph / reference index]
    C --> I[Impact analyzer]
    G --> I
    I --> B[ContextBuilder<br/>ranking + budget]
    B --> L[LLM reviewers]
    L --> V[ReviewValidator]
```

## 3) Hiện trạng so với pipeline (đánh giá ngày 2026-12-29)

| Bước | Trạng thái | Ghi chú |
|---|---|---|
| Git Diff Analysis | ✅ Có | `context/diff_parser.py` parse hunk, map số dòng old/new |
| AST Parsing | ❌ Chưa | Không có `ast`/Tree-sitter/Babel |
| Call Graph | ❌ Chưa | |
| Contract Change Detection | ❌ Chưa | |
| Impact Analysis | ❌ Gần như chưa | `search_symbol` (regex, `tools/repository_tools.py`) chỉ do LLM tự gọi, không phân biệt call site và text thường |
| Context Builder có budget | ⚠️ Một phần | `context/context_builder.py` có budget 60k ký tự + ranking `related_context`, nhưng nguồn context nghèo |

### Các khoảng trống cần sửa trước (blocker)

1. **Backend không truyền `repo_root`** – `backend/app/services/review_runner.py` chỉ gửi `diff`, nên nhánh lấy context trong engine không chạy; review hiện là Diff Only.
2. **Prompt bỏ qua `related_context`** – `reviewers/prompts.py::build_user_prompt` chỉ đưa `repository`, `pull_request`, `changed_files`, `diff` vào LLM.
3. **`harness/agent_runner.py` thiếu import** `RepositoryAccess`, `RepositoryAccessError`, `build_repository_tools`, `parse_diff` (theo đọc code; sẽ `NameError` khi có `repo_root`). Cần thêm test bao phủ nhánh này.
4. **`related_context` hiện chỉ gồm** 3 file đầu của diff + test liên quan, không có caller.
5. `find_related_tests` / `search_symbol` quét theo text, chưa hiểu cú pháp.

## 4) Kế hoạch theo bước

### E0 – Sửa nền tảng (làm trước)

- Sửa import trong `agent_runner.py`; thêm test chạy `run_review` với `repo_root` tạm.
- `build_user_prompt` đưa `related_context` vào prompt (có nhãn rõ: `[changed]`, `[caller]`, `[test]`).
- Backend: clone/checkout repo ở `head_sha` vào thư mục tạm (hoặc fetch file qua GitHub API) và truyền `repo_root`, `base_sha`, `head_sha` vào task.
- Định nghĩa schema context có cấu trúc thay cho `dict` rời rạc (xem mục 5).

### E1 – AST symbol extractor (Python trước)

- Module mới `context/ast_parser.py`:
  - Dùng `ast` chuẩn cho Python: trích `FunctionDef/AsyncFunctionDef/ClassDef`, tên, params (name, default, `*args`, `**kwargs`, keyword-only), số dòng bắt đầu/kết thúc.
  - `changed_symbols(parsed_diff, new_source)`: hàm nào có dòng thay đổi nằm trong range của nó.
- Interface ngôn ngữ-trung-lập: `LanguageAnalyzer` (`extract_symbols`, `extract_calls`) để cắm thêm JS/Vue sau.

### E2 – Contract change detection

- Lấy phiên bản cũ của file qua `base_sha` (DB đã có `base_sha` từ migration `20261213_0005`) hoặc dựng ngược từ diff khi không có repo.
- So sánh signature cũ/mới → `ContractChange`:
  - thêm/xoá/đổi tên tham số, đổi thứ tự, thêm tham số bắt buộc (không default), đổi kiểu trả về (nếu có annotation).
  - Phân loại `breaking` / `compatible` (thêm tham số có default là compatible).

### E3 – Call graph / reference index

- Quét repo (có giới hạn file/size như `RepositoryAccess.policy`) và dựng index: `symbol → [call sites]` bằng AST (`ast.Call` với `Name`/`Attribute`).
- Xử lý import alias (`from calculator import calculate_discount as cd`) ở mức MVP; chấp nhận không chính xác với dynamic dispatch và ghi rõ trong output (`confidence`).
- Cache index theo `head_sha` để các lần review sau nhanh hơn.

### E4 – Impact analysis

- Với mỗi `ContractChange` breaking: tìm call sites, kiểm tra tương thích số/kiểu đối số (positional/keyword) với signature mới → sinh **candidate finding** có sẵn `file`, `line`, `reason`.
- Với thay đổi không đổi signature: lấy caller trực tiếp (depth 1) làm context, xếp hạng thấp hơn.
- Giới hạn: tối đa N caller/symbol, tối đa depth 1 (MVP).

### E5 – Context Builder nâng cấp

- Nâng `ContextBuilder` nhận `impacted` và `contract_changes`, đưa vào `related_context` dưới dạng **snippet** (hàm caller ± vài dòng) thay vì cả file.
- Thứ tự ưu tiên (tránh cắt diff):
  1. Diff
  2. Hàm bị sửa (signature mới + cũ)
  3. Call sites bị ảnh hưởng của contract breaking
  4. Direct callers khác
  5. Test liên quan
  6. Guidelines
- Ghi vào metadata: số token/ký tự từng nhóm, phần bị cắt, để debug (liên quan Context Preview ở `context-engineering-concepts.md`).

### E6 – Tích hợp reviewer & validator

- Candidate finding từ E4 đưa vào prompt như "bằng chứng đã xác minh bằng phân tích tĩnh" để LLM giải thích nguyên nhân và đề xuất cách sửa.
- `ReviewValidator`: cho phép finding trỏ tới file **ngoài diff** nếu file đó nằm trong `related_context`; vẫn kiểm tra line hợp lệ.
- Finding bắt buộc: `file_path`, `line_number`, nguyên nhân, `suggested_fix`.

### E7 – JavaScript / Vue (MAX4)

- Parser: Tree-sitter (`tree-sitter-javascript`, `tree-sitter-typescript`) hoặc Babel Parser chạy qua subprocess Node. Với file `.vue`, tách `<script>` rồi parse.
- Phân tích `import`/`export` và function call; ưu tiên named export & call trực tiếp.
- Bổ sung `LanguageAnalyzer` JS/TS tương ứng E1–E4.
- Quyết định chọn Tree-sitter vs Babel cần spike ngắn (xem rủi ro).

## 5) Thay đổi file dự kiến

| File | Thay đổi |
|---|---|
| `ai-agent-engine/src/agent_engine/context/ast_parser.py` | Mới – symbol/signature extractor |
| `.../context/call_graph.py` | Mới – reference index, call sites |
| `.../context/contract.py` | Mới – `ContractChange`, so sánh signature |
| `.../context/impact.py` | Mới – impact analysis, candidate findings |
| `.../context/models.py` | Thêm dataclass `Symbol`, `Signature`, `ContractChange`, `ImpactedCallSite` |
| `.../context/context_builder.py` | Nhận impact, ưu tiên snippet, budget theo nhóm |
| `.../harness/agent_runner.py` | Sửa import; gọi pipeline E1–E4 trước vòng LLM |
| `.../reviewers/prompts.py` | Đưa `related_context` + impact vào prompt |
| `.../validators/review_validator.py` | Cho phép file ngoài diff nếu có trong context |
| `backend/app/services/review_runner.py` | Checkout repo, truyền `repo_root`, `base_sha`, `head_sha` |
| `ai-agent-engine/tests/` | Test mới cho từng module + fixture `calculator/order` |

## 6) Test

- **Fixture chủ đạo** (tái hiện ví dụ video): repo nhỏ với `calculator.py`, `order.py`; diff thêm tham số thứ ba. Kỳ vọng: pipeline xác định `order.py:44` (hoặc dòng tương ứng) là call site vi phạm mà không cần LLM.
- Unit test:
  - extractor: default, `*args/**kwargs`, kw-only, async, method trong class.
  - contract: thêm tham số có/không default, đổi tên, đổi thứ tự.
  - call graph: alias import, gọi qua attribute, symbol trùng tên khác module (kiểm tra không báo nhầm).
  - ContextBuilder: diff không bao giờ bị cắt vì snippet; budget được tôn trọng.
  - `agent_runner`: nhánh có `repo_root` chạy được.
- Evaluation (liên kết Phase D): thêm bộ PR mẫu "lỗi nằm ngoài diff" vào evaluation harness, đo precision/recall và **token/review** cho 3 chế độ Diff Only / Full / Smart Context.

## 7) Deliverables

- Pipeline Smart Context cho Python chạy end-to-end trong engine.
- Backend truyền được repo/base_sha để pipeline hoạt động thật.
- Finding chỉ đúng file/line của caller bị ảnh hưởng, kèm nguyên nhân và cách sửa.
- Báo cáo so sánh token và độ chính xác giữa 3 chế độ.
- (Sau) Hỗ trợ JS/Vue.

## 8) Acceptance criteria

- [ ] Fixture `calculate_discount` → hệ thống chỉ ra đúng caller bị ảnh hưởng, kể cả khi file đó không nằm trong diff.
- [ ] Thay đổi chỉ thêm tham số có default → **không** báo contract break.
- [ ] Token gửi LLM của Smart Context thấp hơn Full Codebase trên cùng fixture.
- [ ] Diff không bao giờ bị cắt để nhường chỗ cho context phụ.
- [ ] `run_review` với `repo_root` không lỗi; có test.
- [ ] Mọi finding có `file_path`, `line_number`, nguyên nhân, `suggested_fix`.

## 9) Rủi ro & hướng xử lý

| Rủi ro | Xử lý |
|---|---|
| Call graph tĩnh sai với dynamic dispatch, decorator, `getattr` | Ghi `confidence`, chỉ auto-flag khi match chắc chắn; còn lại để LLM đánh giá |
| Trùng tên symbol ở nhiều module | Resolve theo import; nếu không chắc, giảm confidence thay vì kết luận |
| Repo lớn → quét chậm | Giới hạn file/size, cache index theo `head_sha`, chỉ index file có đề cập tên symbol (pre-filter bằng text) |
| Không có base version để so signature | Dựng signature cũ từ dòng `-` của diff; fallback sang `base_sha` qua GitHub API |
| JS/Vue khó hơn Python (dynamic, nhiều pattern export) | Làm Python trước; spike Tree-sitter vs Babel; giới hạn MVP ở named export + call trực tiếp |
| Chi phí clone/checkout repo | Shallow fetch theo `head_sha`, hoặc đọc file qua API khi chỉ cần vài file |
| Bảo mật khi checkout code | Giữ policy của `RepositoryAccess` (giới hạn path, redact secret), chạy checkout trong thư mục tạm và dọn sau review |

## 10) Thứ tự thực hiện đề xuất

1. E0 (sửa blocker, thêm test) →
2. E1 + E2 (Python signature + contract) →
3. E3 + E4 (call graph + impact) với fixture `calculator/order` →
4. E5 + E6 (context builder, prompt, validator) →
5. Đo token/precision, cập nhật `implementation-status-and-roadmap.md` →
6. E7 (JS/Vue).
