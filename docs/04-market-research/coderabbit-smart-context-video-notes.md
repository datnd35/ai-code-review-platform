# CodeRabbit video: Diff Only, Full Codebase và Smart Context

> Cập nhật: 2026-12-30  
> Nguồn: transcript và 3 ảnh chụp màn hình từ video của CodeRabbit (khoảng 9 phút)  
> Đây là video nguồn ý tưởng của [Phase E – Smart Context plan](../03-implementation/ai-engine/phase-e-smart-context-impact-analysis-plan.md). Note này ghi lại nội dung và đánh giá; kế hoạch triển khai nằm ở Phase E.

## 1) Bug dùng để so sánh

App e-commerce nhỏ viết bằng Python:

```python
# trước
def calculate_discount(price, discount_percent): ...
# sau: thêm tham số bắt buộc
def calculate_discount(price, discount_percent, min_purchase): ...
```

Caller trong `order.py` (dòng 44) vẫn truyền 2 đối số, nên sẽ lỗi khi được gọi. Diff chỉ chứa `calculator.py`: các dòng 4 (signature), 10 (docstring), 14–15 (kiểm tra ngưỡng).

## 2) Ba cách review

| | Diff Only | Full Codebase | Smart Context |
|---|---|---|---|
| Đưa vào LLM | Git diff | Diff + mọi file | Diff + code bị ảnh hưởng |
| Kết quả | Cảnh báo contract mismatch nhưng chỉ đoán caller chưa được sửa | 2 finding, vẫn không đúng dòng | Đúng `order.py:44` |
| Token | 517 input, 116 output | Khoảng 19,000 | Ít hơn rõ rệt (không nêu số) |
| Thời gian | 4 giây | Lâu hơn đáng kể | Nhanh hơn Full Codebase |

Video nói dùng một model GPT "mini" để hiệu ứng dễ thấy.

**Quan sát từ ảnh output Full Codebase:**

- Finding thứ hai ghi `changed_file: "order.py"` dù file này không đổi: schema trộn lẫn "nơi thay đổi" với "nơi bị ảnh hưởng".
- `changed_lines` là `1-2` và `1-1`, không đúng vị trí.
- Finding thứ hai cùng nguyên nhân gốc với finding đầu và nói còn chưa rõ vì thiếu code đầy đủ, dù chế độ này gửi mọi file.

## 3) Pipeline Smart Context trong video

```text
git diff → dòng đã đổi
         → AST: hàm chứa dòng đổi (calculate_discount, dòng 4–16)
         → call graph toàn bộ file Python
         → dòng định nghĩa bị đổi? → coi là contract đã đổi
         → tìm caller → order.py
         → impact snippet
         → LLM: diff + code đã đổi + call site
```

Ý chính: **chọn đúng context**. Dùng phân tích tất định để tìm nơi bị ảnh hưởng, LLM giải thích và đề xuất sửa.

## 4) Giới hạn của demo

- Một bug, một lần chạy, một ngôn ngữ; chưa đủ để kết luận về chất lượng nói chung.
- Video của vendor. Phần mở đầu phản đối việc để agent viết code tự review, nhưng demo chỉ so sánh ba cách lấy context.
- "Dòng định nghĩa bị đổi" là heuristic thô: bỏ sót signature nhiều dòng, đổi giá trị trả về hoặc exception; báo động cả khi thêm tham số có default. Phase E (E2) so signature cũ/mới là tốt hơn.
- Call graph theo tên dễ sai với alias, trùng tên, dynamic dispatch.
- Type checker (ví dụ Pyright) có thể bắt được lỗi thiếu đối số mà không cần LLM. Điểm này **chưa được chạy kiểm chứng**, nhưng nên dùng làm baseline khi đánh giá.

## 5) Đối chiếu với dự án (2026-12-30)

| Vấn đề | Cách xác nhận |
|---|---|
| Review thực tế là Diff Only: backend chỉ gửi `diff` | Đọc `review_runner.py` |
| Prompt không chứa `related_context` | Chạy code |
| `run_review` với `repo_root` bị `NameError` | Chạy code |
| **`ReviewValidator` loại finding tại `order.py:44`** vì file không nằm trong diff | Chạy code |

Nghĩa là hiện tại, dù LLM tìm đúng caller, kết quả vẫn bị bỏ.

## 6) Điểm nên bổ sung vào Phase E

1. **Lọc theo dòng:** E6 chỉ nói cho phép file ngoài diff. Validator còn loại dòng không đổi **trong file đã đổi**, nên caller nằm cùng file với hàm bị sửa vẫn bị mất.
2. **Thứ tự:** nên sửa validator cùng lúc với E5, nếu không kết quả của E1–E5 không hiện ra.
3. **Đường chạy của backend:** backend gọi thẳng `ReviewAgent.step`, nên chỉ truyền `repo_root` (E0) là chưa đủ; cần chuyển sang `AgentRunner` hoặc đưa bước lấy context vào `ReviewAgent`.
4. **Schema finding:** tách `cause_file`/`cause_line` (nơi đổi contract) khỏi `file_path`/`line_number` (nơi hỏng).
5. **Eval:** dùng fixture này cho cả 3 chế độ, chạy nhiều lần, đo đúng dòng, token, latency.
