# Greptile Blog: cách xây một code review agent

> Cập nhật: 2026-12-30  
> Nguồn: [Greptile Blog](https://www.greptile.com/blog) (34 bài, đã đọc 30 bài có liên quan, xem [mục 8](#8-nguồn-đã-đọc))  
> Bổ sung cho [greptile-architecture-notes.md](./greptile-architecture-notes.md) (note cũ dựa chủ yếu trên docs).

Quy ước: mục 2–5 tóm tắt **những gì Greptile tự công bố**. Mục 3 (sơ đồ), 6 và 7 là **tổng hợp/đề xuất của chúng ta**.

## 1) Kết luận nhanh

1. **Bản demo "diff vào LLM rồi comment ra" làm được trong một ngày.** Phần khó là: biết agent bỏ sót gì (eval), hiểu codebase, chi phí, nhiễu và tính nhất quán giữa các lần chạy.
2. **Đi từ flowchart cố định sang agent loop có tool**, rồi sang nhiều agent hẹp chạy song song.
3. **Nhiễu không giải quyết được chỉ bằng prompt.** Greptile cần feedback của từng team để lọc.
4. **Context tốt = index ở mức function + mô tả bằng ngôn ngữ tự nhiên + quan hệ giữa các thành phần.**
5. **Dùng đúng model cho từng subtask**, và nên để model review khác model viết code.
6. **Đọc code có trần**; bước tiếp theo là chạy code trong sandbox và đính kèm bằng chứng.

## 2) Tiến hoá kiến trúc

| Mốc | Phiên bản / tính năng | Thay đổi chính | Số liệu Greptile công bố |
|---|---|---|---|
| 06/2024 | Seed | RAG cho codebase: coi codebase là graph, lần theo reference | ~400 team |
| 10/2024 | 2.0 | Code graph (function, class, file, directory); review, tích hợp Jira/Linear, API | 900+ team |
| 12/2024 | Lọc nhiễu | Lọc comment bằng embedding từ feedback | Address rate 19% → 55%+ |
| 05/2025 | Memory | Long-term memory, MCP (Jira/Notion/Google Docs), rule theo phạm vi | |
| 09–11/2025 | v3 | Bỏ flowchart, chuyển sang agent loop; học từ comment của người | Upvote/downvote 1.44 → 5.13; action rate 34.75% → 59.24% |
| 03/2026 | v4 | Bắt bug khó tốt hơn, ít false positive hơn | % comment được xử lý 30% → 43% |
| 06/2026 | TREX | Chạy code trong sandbox, kèm artifact | Bắt thêm 20% bug trong eval |
| 07/2026 | Model Inversion | Chọn model review khác model viết code (thử nghiệm) | Catch rate +~10% |
| 08/2026 | v5 | Swarm agent, mỗi agent kiểm một giả thuyết bug | Median review 5:04 → 2:25; % addressed 52% → 66% |
| 09/2026 | Base / Plus / Apex | Tier sâu hơn: nhiều subagent và thời gian hơn | 1 / 3 / 10 credit mỗi review |
| 11/2026 | PR inbox | Merge status, code tour, chat với PR, bulk approve | |
| 12/2026 | v6 | Kết hợp nhiều frontier model; công bố Validation Bench | Xem [mục 4.7](#47-đánh-giá-chất-lượng-eval) |

## 3) Sơ đồ tổng hợp

Ghép từ nhiều bài ở các thời điểm khác nhau, **không phải sơ đồ chính thức**.

```text
          [Indexing agent chạy nền] --> Knowledge base / wiki + code graph
          (merge vào main, lịch định kỳ, revert, incident)
                                               |
PR webhook --> Orchestrator (diff + metadata) <+-- Rules, memory, Jira/Docs (MCP)
                    |
                    +--> Agent giả thuyết #1..N (grep, đọc file, git history)
                    +--> TREX subagent mỗi issue (sandbox, browser, API)
                    +--> Security scanner tất định + AI lọc false positive
                    |
               Lọc nhiễu (feedback theo team)
                    |
     Summary + inline comment (P0/P1/P2) + artifact + prompt sửa lỗi
                    |
     Feedback (addressed, reply, reaction) --> memory
```

## 4) Chi tiết theo chủ đề

### 4.1 Ngữ cảnh codebase

**Retrieval**

- Semantic search trên code thô cho kết quả kém. Trong ví dụ của Greptile, query giống mô tả tiếng Anh của hàm (0.815) hơn giống chính code (0.728).
- Chunk theo function tốt hơn theo file (0.768 so với 0.739); phần thừa trong chunk làm giảm chất lượng retrieval.
- Hướng làm: dịch code sang mô tả tự nhiên rồi mới embed.

**Knowledge base (wiki)**

- Một agent crawl repo định kỳ và duy trì wiki nội bộ: phần này làm gì, hoạt động ra sao, kết nối với đâu, bug từng xảy ra, vùng rủi ro.
- Nên đưa cả revert và incident vào wiki. PR vá một bug đã merge được ghi thành "vùng rủi ro" cho lần sau.
- Wiki được đưa vào sandbox của agent, tiết kiệm token vì agent không phải học lại codebase.

**Blast radius và intent**

- Nhiều bug nằm ở code không đổi, cách diff vài lời gọi hàm, nên cần lần theo data flow và call chain.
- Code có thể đúng cú pháp nhưng sai ý định. Cần ticket, design doc và tài liệu trong repo.
- Tự nhận diện `CLAUDE.md`, `.cursor/rules`... để lấy chuẩn của team.

### 4.2 Agent loop và orchestration

**v2 → v3.** v2 là flowchart: lấy context một lần rồi sinh comment, nên không đi tiếp được khi phát hiện file thứ ba cần đọc. v3 cho LLM chạy loop với tool (codebase search, learned rules) và giới hạn rất cao. Greptile cho biết dùng khoảng 3 lần context token so với v2, nhưng chi phí inference cho khách self-hosted giảm 75% nhờ cache hit cao.

**v5.** Agent làm tốt hơn khi phạm vi hẹp: mỗi agent điều tra một giả thuyết bug, chạy song song nên nhanh hơn và vẫn đào sâu được.

**Bài học từ TREX** (ba lần thiết kế):

1. Agent test tách rời: test không liên quan, khám phá trùng lặp, tốn compute.
2. Gộp một agent: quá tải context.
3. Orchestrator + subagent cho từng issue: subagent kế thừa những gì orchestrator đã biết nhưng có context window riêng.

**Hành vi model** (nghiên cứu model inversion, đo trên Claude Opus 4.7 và GPT 5.5):

- Review trace chia 3 pha: Scope (đọc diff) → Investigate (tìm bằng chứng) → Summarize.
- Opus đi rộng (khoảng 7–8 comment/review), GPT đi sâu (1–2).
- GPT có lúc nhận ra bug trong reasoning nhưng không post. Nguyên nhân tác giả nghi ngờ: system prompt yêu cầu hạn chế nhiễu xung đột với yêu cầu "be thorough".

### 4.3 Giảm nhiễu

Phân tích ban đầu (2024): khoảng 19% comment tốt, 2% sai, 79% là nit.

| Cách thử | Kết quả |
|---|---|
| Prompt, few-shot | Thất bại: giảm nit thì mất luôn comment quan trọng |
| LLM thứ hai chấm severity 1–10 | Thất bại: gần như ngẫu nhiên, lại chậm |
| Embedding comment + vector DB theo team | Hiệu quả: address rate lên 55%+ |

Luật lọc: chặn comment mới nếu rất giống ít nhất 3 comment từng bị downvote; cho qua nếu giống ít nhất 3 comment được upvote; trường hợp còn lại cũng cho qua.

Các lớp bổ sung: rule giới hạn theo repo/thư mục/pattern file, memory học từ comment của người, và (v3) agent tự phản biện giả thuyết trước khi comment.

### 4.4 Model routing và chi phí

- Chi phí agent tự xây: khoảng $2–20 mỗi lần chạy, và mỗi PR thường chạy 2–3 lần trở lên.
- Phần lớn token là đọc file, trong đó nhiều file không liên quan. Dùng model rẻ lọc trước rồi mới đưa cho frontier model.
- Việc nặng token nhưng dễ (grep, trace) dùng model nhanh, open source.
- Router riêng cho từng việc. Ví dụ: phân loại reply của dev thành `reply` / `acknowledge` / `skip`, và index codebase, đã thử với Nemotron 3 Ultra (bản pre-release): rẻ hơn khoảng 4.5 lần khi phân loại; index nhanh hơn 73%, rẻ hơn 62%.
- Nemotron 3 Super (120B) làm first pass tốt (một ví dụ: 12.5 giây, 2 tool call), nhưng yếu khi bug cần context ngoài diff.
- **Model inversion:** nhận diện tác giả qua commit trailer, branch prefix (`codex/`), tiêu đề PR, rồi dùng model khác để review. Greptile ghi rõ đây là thử nghiệm.

### 4.5 Kiểm chứng bằng thực thi (TREX)

- Orchestrator chọn hành vi đáng chạy, mỗi issue một subagent, chạy song song.
- Sandbox dùng một lần cho mỗi review. Dùng base image và snapshot theo repo để khởi động nhanh, vẫn fetch đúng commit và rotate credential.
- Mỗi finding kèm artifact: log, screenshot, API trace, script, video. Lý do: bản đầu chỉ có gạch đầu dòng và agent đôi khi bịa về mức độ đã test. "Bằng chứng tệ còn hơn không có".
- Harness không phụ thuộc model; orchestrator và subagent có thể dùng provider khác nhau.
- Khó nhất khi tự xây: dev box cấu hình được và bản đồ "phần code nào → user flow nào".
- Computer use: accessibility tree giúp nhiều cho model yếu, gần như không khác biệt với 3 model mạnh nhất được thử. TREX luôn dùng screenshot, click theo element ID khi có, fallback toạ độ.

### 4.6 An toàn cho agent

- Giả định mọi thứ process của agent nhìn thấy đều có thể bị lộ cho người dùng.
- Không chỉ dựa vào sanitize ở tầng ứng dụng; chặn ở kernel bằng mount namespace và đổi root.
- Greptile chạy agent trong container **rootless podman** bị khoá chặt.

### 4.7 Đánh giá chất lượng (eval)

- Bug thật rất hiếm nên một công ty đơn lẻ khó đo cải tiến. Cách làm: dựng dataset từ PR lịch sử có bug đa dạng rồi tối ưu trên đó.
- [Validation Bench](https://github.com/greptileai/validation-bench): 1,046 bug đã xác minh, 168 PR, 36 repo open source; công khai dataset, grader, harness. Bug chỉ mình Greptile tìm được bị loại.
- Lý do bỏ benchmark nội bộ khoảng 60 PR: bị bão hoà, thiên về bug Greptile vốn đã bắt được, ground truth thiếu nên khó đo precision.

| v6 trên Validation Bench (bug critical + severe) | Recall | Ghi chú |
|---|---|---|
| Apex | 83.3% | Precision 81.5% |
| Base | 69.8% | $1/review |
| Codex + Astra 6.3 (reasoning cao nhất) | 69.6% | $2.68/review |

Tiêu chí khi thử model mới: tìm được bug thật, comment hành động được, ít nhiễu, lấy đúng lượng context. Đọc cả trace chứ không chỉ kết quả. TREX đo thêm độ nhất quán giữa các lần chạy và ưu tiên độ chính xác hơn latency.

### 4.8 Đầu ra và vòng lặp với coding agent

- Severity: P0 (sẽ hỏng production), P1 (bug thật), P2 (style/nit).
- Mỗi comment có prompt copy sẵn cho coding agent; MCP server cho agent lấy comment và rule đã học.
- Vòng lặp mong muốn: người nêu ý định → coding agent viết → review agent tìm lỗi → sửa đến khi pass; mơ hồ thì hỏi người.
- Ba câu hỏi khi validate một thay đổi: có phá cam kết với người dùng không, có làm tăng rủi ro phá về sau không, có đúng ý định tác giả không.

### 4.9 Quan điểm sản phẩm

- **Độc lập:** reviewer không nên là bên viết code; Greptile không làm tính năng sinh code.
- **Cùng model vẫn có ích** (bài 05/2025): API stateless và scaffolding khác nhau. Nghiên cứu 07/2026 cho thấy đổi model còn tốt hơn.
- **Hybrid security:** scanner tất định thu hẹp không gian tìm kiếm, AI lọc false positive và phát hiện chuỗi khai thác.
- **Định hướng có thay đổi:** bài 01/2026 nói không làm UI review, bài 11/2026 ra PR inbox.

### 4.10 Dữ liệu về PR do AI viết

- PR có dấu hiệu do AI viết trọn vẹn: 0.86% (02/2025) → 27.6% (04/2026).
- Không thấy PR của agent tệ hơn người một cách rõ rệt, nhưng **kiểu lỗi khác nhau**. Tỷ lệ so với người (theo LOC, đo bằng keyword trên comment của Greptile):

| Nhóm lỗi | Claude | Codex | Devin | Cursor BG |
|---|---|---|---|---|
| IDOR / thiếu tenant check | 1.75× | 0.88× | 0.69× | 1.31× |
| Off-by-one | 1.64× | 0.55× | 0.64× | 2.27× |
| N+1 query | 1.27× | 0.64× | 0.45× | 3.45× |
| Phá hành vi cũ | 1.25× | 1.34× | 0.89× | 2.37× |
| Env/config | 1.45× | 1.35× | 1.35× | 0.95× |

- Số vòng review tăng theo kích thước PR: 1.27 (<10 LOC) → 3.54 (1000+ LOC).
- Trên repo openclaw, tỷ lệ merge giảm từ ~48% xuống dưới 9.3% khi PR tăng vọt; tác giả cho rằng cần tín hiệu uy tín người gửi.

## 5) Lưu ý khi dùng số liệu

- Đây là số liệu của chính vendor; Validation Bench cũng do Greptile xây.
- "Addressed", "action rate", "acceptance rate" là các metric khác nhau hoặc đo ở thời điểm khác nhau. **Không so trực tiếp** 55% (2024) với 43% (v4). Một số metric do LLM chấm.
- Nghiên cứu PR của agent có hạn chế tác giả tự nêu: nhận diện tác giả dựa vào dấu vết, có thể lẫn pre-review của agent khác.
- Chưa công bố: thuật toán xây graph, cách sinh giả thuyết bug ở v5, prompt, cách kết hợp model ở v6, ngưỡng similarity của bộ lọc.

## 6) So sánh với dự án này

Đối chiếu với code `ai-agent-engine` ngày 2026-12-30:

| Năng lực | Greptile | Dự án hiện tại |
|---|---|---|
| Luồng review | Agent loop + swarm | 3 reviewer gọi LLM tuần tự, một lượt |
| Tool do model điều khiển | Có | Chưa; `ToolExecutor` chỉ được gọi tất định để lấy trước context |
| Context | Graph + wiki + tài liệu ngoài | Diff (ngân sách 60,000 ký tự); context bổ sung chưa vào prompt |
| Lọc nhiễu | Feedback + embedding + rule | `ReviewValidator`: schema, file/dòng thay đổi, evidence; chưa dedupe hay ngưỡng |
| Memory | Học theo team | Mới có dataclass trong `memory/base.py` |
| Model | Router, đa provider | Một model (`AI_LLM_MODEL`, mặc định `gpt-4o-mini`) |
| Thực thi code | Sandbox (TREX) | Chưa |
| Eval | Validation Bench | Có unit test, chưa thấy bộ đo recall/precision |

### Vấn đề cần sửa trước khi cải tiến

1. `harness/agent_runner.py` thiếu import `RepositoryAccess`, `RepositoryAccessError`, `build_repository_tools`, `parse_diff`. Chạy `run_review` với `repo_root` bị `NameError`. Hiện chưa thấy caller nào truyền `repo_root`.
2. `reviewers/prompts.py::build_user_prompt` không đưa `related_context` vào prompt.
3. `context/context_builder.py` loại mọi `related_context` trùng file đã đổi, nên nội dung đầy đủ của file đổi (được `AgentRunner` lấy trước với relevance 100) bị bỏ.
4. `validators/review_validator.py` loại finding nằm ngoài file/dòng đã đổi, nên lỗi ở caller không được giữ lại.

Mục 1, 2 và 4 đã kiểm tra bằng cách chạy code; mục 3 rút ra từ đọc code. Cách xử lý chi tiết nằm ở [Phase E plan](../03-implementation/ai-engine/phase-e-smart-context-impact-analysis-plan.md).

## 7) Đề xuất lộ trình

| Ưu tiên | Việc | Tiêu chí xong |
|---|---|---|
| P0 | Sửa 4 vấn đề ở mục 6, thêm test cho đường có `repo_root` | Context bổ sung xuất hiện trong prompt |
| P0 | Bộ eval nhỏ: 20–30 PR có bug đã biết (tự thu thập hoặc lấy một phần Validation Bench sau khi kiểm tra license) | Báo cáo recall, precision, độ ổn định, cost, latency cho mỗi thay đổi |
| P1 | Dedupe finding giữa 3 reviewer, thêm `confidence` vào schema prompt | Giảm comment trùng mà recall không giảm |
| P1 | Lưu feedback cho từng finding (accepted/dismissed/fixed) | Có dữ liệu để lọc nhiễu |
| P1 | Native tool calling + agent loop có giới hạn (số bước, token) | Agent tự lần theo được call chain nhiều bước |
| P2 | Đọc `CLAUDE.md`/rule file, rule theo đường dẫn; lọc bằng embedding khi đủ feedback | Tỷ lệ finding bị dismiss giảm |
| P2 | Index theo function (AST/call graph) kèm mô tả tự nhiên, cập nhật khi merge | Bắt được bug cross-file trong bộ eval |
| P3 | Model rẻ cho lọc file, model mạnh cho phán đoán; thử model inversion | Giảm cost mỗi PR ở cùng recall |
| P3 | Orchestrator + agent theo giả thuyết | Recall tăng trên PR lớn |
| Sau cùng | Chạy code trong sandbox cô lập, kèm artifact | Chỉ làm sau khi có isolation đạt yêu cầu ở mục 4.6 |

Nguyên tắc rút ra: **đo được trước, rồi mới tăng độ phức tạp của agent.**

## 8) Nguồn đã đọc

Tất cả có tiền tố `https://www.greptile.com/blog/`.

**Kiến trúc và kỹ thuật**

- [how-to-build-a-code-review-agent](https://www.greptile.com/blog/how-to-build-a-code-review-agent) (bài nên đọc đầu tiên)
- [greptile-v3-agentic-code-review](https://www.greptile.com/blog/greptile-v3-agentic-code-review)
- [trex-code-execution](https://www.greptile.com/blog/trex-code-execution)
- [make-llms-shut-up](https://www.greptile.com/blog/make-llms-shut-up)
- [semantic-codebase-search](https://www.greptile.com/blog/semantic-codebase-search)
- [model-inversion](https://www.greptile.com/blog/model-inversion)
- [sandboxing-agents-at-the-kernel-level](https://www.greptile.com/blog/sandboxing-agents-at-the-kernel-level)
- [trex-computer-use](https://www.greptile.com/blog/trex-computer-use)
- [nvidia-nemotron-ultra-in-code-review](https://www.greptile.com/blog/nvidia-nemotron-ultra-in-code-review)
- [nvidia-nemotron-super-in-code-review](https://www.greptile.com/blog/nvidia-nemotron-super-in-code-review)

**Sản phẩm**

- [greptile-v6](https://www.greptile.com/blog/greptile-v6), [greptile-v5](https://www.greptile.com/blog/greptile-v5), [greptile-v4](https://www.greptile.com/blog/greptile-v4), [introducing-plus-and-apex](https://www.greptile.com/blog/introducing-plus-and-apex)
- [trex](https://www.greptile.com/blog/trex), [code-review-is-evolving](https://www.greptile.com/blog/code-review-is-evolving), [greptile-update](https://www.greptile.com/blog/greptile-update), [greptile-2](https://www.greptile.com/blog/greptile-2)
- [series-a](https://www.greptile.com/blog/series-a), [series-b](https://www.greptile.com/blog/series-b), [seed](https://www.greptile.com/blog/seed)

**Quan điểm và nghiên cứu PR**

- [automating-code-validation](https://www.greptile.com/blog/automating-code-validation), [ai-code-review-bubble](https://www.greptile.com/blog/ai-code-review-bubble), [auditor](https://www.greptile.com/blog/auditor), [ai-code-reviews-conflict](https://www.greptile.com/blog/ai-code-reviews-conflict)
- [rise-of-the-overnight-agents](https://www.greptile.com/blog/rise-of-the-overnight-agents), [prs-on-openclaw](https://www.greptile.com/blog/prs-on-openclaw)

**Đã đọc, ít liên quan đến thiết kế agent:** [two-reviewers](https://www.greptile.com/blog/two-reviewers), [do-larger-prs-get-merged-faster](https://www.greptile.com/blog/do-larger-prs-get-merged-faster), [ai-slopware-future](https://www.greptile.com/blog/ai-slopware-future).

**Không đọc (ngoài chủ đề, xét theo tiêu đề):** brand-refresh, github-ids, contentification-of-software, how-we-engineer.
