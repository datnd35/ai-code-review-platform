# uReview: Uber làm thế nào để kỹ sư tin vào comment của AI?

> Cập nhật: 2026-12-30  
> Nguồn:
> - **[Blog 2025]** [uReview: Scalable, Trustworthy GenAI for Code Review at Uber](https://www.uber.com/us/en/blog/ureview/), Uber Engineering, 12/08/2025
> - **[Talk 2026]** Bài trình bày của Uber về uReview, phiên *Leadership 1 – AI-Native Enterprises*, 30/06/2026 (theo slide và transcript tự động)

---

AI giúp viết code nhanh hơn, nhưng ai sẽ review đống code đó?

Tại Uber, thời gian chờ lượt review đầu tiên đã tăng từ **khoảng 3 giờ (2024) lên 9 giờ (2026)**. PR nhiều hơn, to hơn, và code review trở thành nút thắt cổ chai. Câu trả lời của Uber là **uReview**, một nền tảng AI code review tự xây.

Điều đáng học không nằm ở việc "gọi LLM để review code", mà ở cách họ làm cho kết quả **đủ đáng tin để kỹ sư không bỏ qua**.

## Vì sao Uber không mua công cụ có sẵn?

| Yêu cầu | Lý do |
|---|---|
| Hỗ trợ Phabricator | Uber dùng Phabricator từ lâu và đang chuyển dần sang GitHub |
| Review trong inner loop | Coding agent phải được review theo cùng bộ rule như con người |
| Team tự sở hữu | Hàng trăm team, không thể quản lý rule và knowledge tập trung |
| Context nội bộ | Cần postmortem, domain knowledge và tín hiệu nội bộ |
| Điều chỉnh effort/chi phí | Mức review phụ thuộc rủi ro và độ phức tạp của thay đổi |
| Nhất quán | Security và compliance review phải luôn chạy, không trông chờ team tự nhớ |

Blog 2025 cũng cho biết các công cụ bên thứ ba mà Uber thử trên code của họ gặp nhiều false positive, nhiều comment đúng nhưng ít giá trị, và không kết nối được hệ thống nội bộ.

## Kiến trúc: một engine, nhiều generator

```mermaid
flowchart TD
    GH["GitHub<br/>webhook · reactions · replies"] --> D
    PH["Phabricator<br/>webhook · reactions · replies"] --> D
    AL["Agent Loop<br/>gRPC API"] --> D
    D["Dispatch<br/>review request · feedback · routing"] --> G
    subgraph G["Generators"]
        SP["Single prompt<br/>General · AI Linters"]
        AG["Agent<br/>Deep Reviews · Custom Agents"]
        TP["Third-party"]
    end
    G --> P["Post-process<br/>rate · categorize · deduplicate"]
    P -->|inner loop| AL
    P -->|outer loop| GH
    P -->|outer loop| PH
    D --> F["Feedback<br/>reactions · replies · sentiment"]
    F --> E[("Eval Dataset")]
    E --> G
```

*Sơ đồ vẽ lại từ slide "uReview Architecture" [Talk 2026].*

- **Dispatch** nhận yêu cầu review, nhận feedback và định tuyến.
- **Generators** được tinh chỉnh cho các mức chất lượng/chi phí khác nhau. Cắm được cả công cụ bên thứ ba để so sánh.
- **Post-process** chấm điểm, phân loại, lọc và khử trùng lặp, chỉ giữ comment có độ tin cậy cao và hành động được.

Khâu cuối là then chốt. Theo [Blog 2025], comment sinh ra không được đăng thẳng lên PR:

1. Một prompt thứ hai chấm chất lượng và gán confidence score, với ngưỡng riêng theo assistant, ngôn ngữ và loại lỗi.
2. Bộ lọc semantic similarity gộp các gợi ý trùng nhau.
3. Bộ phân loại chặn những category mà developer ít thấy giá trị.

## Hành trình tiến hóa: đo được mới tối ưu được

Ban đầu uReview rất đơn giản: một prompt kiểm tra logic từng file, một agent review kỹ hơn, và một dispatcher chọn giữa hai bên. Dữ liệu thu về chỉ có chi phí, khảo sát NPS, Google Form và hỗ trợ qua Slack.

| Giai đoạn | Tín hiệu bổ sung | Tác dụng |
|---|---|---|
| 1. Early uReview | Chi phí, khảo sát | Chất lượng so với chi phí phân tán khắp nơi |
| 2. Feedback sentiment | Phân loại reply của developer (tích cực/tiêu cực, nhóm vấn đề) | Phát hiện và sửa được nhiều lớp lỗi |
| 3. Runtime profiling | **Addressal rate** và **agent trajectory** (tool call, quá trình suy luận) | Hiểu *vì sao* agent làm vậy, từ đó tăng chất lượng và giảm chi phí |

Mục tiêu là đưa càng nhiều review càng tốt vào góc **chất lượng cao, chi phí thấp**.

Một bài học thẳng thắn từ talk: **model không biết khi nào nó sai**. Nó cần style guide, pattern và anti-pattern của từng team, cùng guardrail để không phí lượt vào việc không cần thiết.

## Review Stack: từ tổng quát đến chuyên biệt

| Phạm vi | Dùng chung | Tùy biến theo team |
|---|---|---|
| **Một file** | **General Purpose**: tìm bug và lỗi logic (zero-shot prompt) | **AI Linters**: rule do team viết, mỗi rule một mối quan tâm (few-shot) |
| **Nhiều file** | **Deep Reviews**: skill riêng theo ngôn ngữ (agent skill tối ưu bằng GEPA) | **Custom Agents**: hướng dẫn và trọng tâm của team (skill + knowledge base) |

Để hàng trăm team dùng được, Uber cần ba thứ:

- **Ownership:** tận dụng hệ thống ownership sẵn có, đặt cấu hình ngay trong repo cạnh code.
- **Dispatch:** định tuyến tất định, có xét rủi ro và độ phức tạp.
- **Observability:** trả volume, chi phí, sentiment, addressal rate và agent trajectory về cho từng team.

Viết skill hóa ra là phần dễ: nhiều team chỉ việc nhờ Claude đọc các PR review cũ rồi viết ra. **Phần khó là chạy skill đó ở quy mô lớn với chất lượng ổn định và chi phí thấp.**

## Một engine, hai đối tượng

| | Inner loop (agent đọc) | Outer loop (con người đọc) |
|---|---|---|
| Giao diện | API/CLI chuyên dụng | UI gốc và webhook của GitHub/Phabricator |
| Độ chính xác | Rất cao, tránh *cavitation* | Cao, không chấp nhận false positive |
| Feedback | Fix rate | Reply và reaction |

*Cavitation* ở đây là vòng lặp agent sửa theo một comment kém, bị review lại, rồi phải sửa ngược. Agent sẵn sàng sửa cả 100 lỗi vặt (nit) trên một PR, còn kỹ sư thì sẽ bực.

Vậy con người có bị loại khỏi code review? Uber cho rằng **outer loop được mở rộng chứ không bị xóa bỏ**. Kỹ sư chuyển trách nhiệm lên tầng cao hơn: kiến trúc, domain và tư duy sản phẩm, thay vì chi tiết cài đặt.

## Kết quả

Đây là số liệu Uber tự công bố. Hai nguồn cách nhau gần một năm và có thể đo khác nhau, nên không nên so sánh trực tiếp.

**[Blog 2025]**

| Chỉ số | Giá trị |
|---|---|
| Độ phủ | Hơn 90% trong khoảng 65.000 diff mỗi tuần¹ |
| Comment được đánh giá hữu ích | Trên 75% |
| Comment được xử lý | Trên 65% |
| Thời gian review (median) | 4 phút |
| Thời gian tiết kiệm (ước tính) | Khoảng 1.500 giờ/tuần, giả định mỗi commit tốn 10 phút nếu người thứ hai review |

¹ Bài blog có một chỗ ghi 65.000 diff **mỗi tháng**, không khớp với con số mỗi tuần ở phần mở đầu.

**[Talk 2026]**

| Chỉ số | Giá trị |
|---|---|
| Số comment | Khoảng 25.000 mỗi tuần |
| Comment nhận được feedback | Khoảng 10% |
| Feedback tiêu cực | Khoảng 4% (diễn giả nói "4% số PR") |
| Addressal rate | Khoảng 67% |
| Lỗi high severity được xử lý | Gần 3/4 |
| So với bản cài đặt ngây thơ | Chi phí giảm khoảng 60%, chất lượng và độ chính xác tăng khoảng 70% (không nêu rõ metric) |

## 5 bài học cho ai đang xây AI code reviewer

1. **Precision quan trọng hơn số lượng.** Vài comment sai là đủ để developer bỏ qua toàn bộ.
2. **Đừng tin một lần gọi LLM.** Cần sinh, chấm, lọc rồi khử trùng lặp.
3. **Feedback và observability là tính năng lõi**, không phải phần làm thêm sau.
4. **Chọn đúng loại lỗi.** [Blog 2025] cho thấy bug correctness, thiếu error handling và vi phạm best practice được đón nhận; góp ý style, readability và tối ưu vặt bị đánh giá kém.
5. **Rollout từng bước.** Triển khai theo từng team hoặc assistant, có số liệu để quyết định đi tiếp hay dừng.

## Áp dụng cho dự án của chúng ta

Đây là đề xuất, chưa phải tính năng đã triển khai. Nền tảng liên quan là [kế hoạch Phase D](../03-implementation/ai-engine/phase-d-evaluation-observability-guardrails-plan.md).

| Ưu tiên | Việc cần làm |
|---|---|
| Ngay | Thêm bước grader, ngưỡng confidence và dedup đơn giản trước khi đăng comment |
| Ngay | Lập eval dataset cố định; log tool call, token, chi phí và latency theo từng run |
| Tiếp theo | Thu feedback và đo addressal rate. Phase D đang để human feedback cho tương lai, nên cân nhắc làm sớm hơn |
| Sau đó | Rule theo team đặt trong repo; định tuyến theo rủi ro; API/CLI cho coding agent |

---

**Tóm lại:** lợi thế của uReview không nằm ở một prompt hay một model, mà ở cả hệ thống xung quanh: **lọc chất lượng, đo lường, feedback và quyền tùy biến của từng team**.

Xem thêm: [note kiến trúc uReview](./uber-ureview-architecture-notes.md) · [note kiến trúc Greptile](./greptile-architecture-notes.md)
