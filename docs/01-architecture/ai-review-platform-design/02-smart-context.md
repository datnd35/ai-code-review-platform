# Smart Context và Impact Analysis

## Luồng xử lý

```mermaid
flowchart LR
    D[Diff] --> P[Diff parser]
    P --> A[AST base và head]
    A --> C[Contract detector]
    A --> I[Symbol index]
    I --> G[Reference graph]
    C --> B[Impact analyzer]
    G --> B
    B --> R[Rank snippets]
    P --> R
    R --> T[Context budget]
    T --> L[Reviewer]
```

## Thiết kế

- Dùng Python `ast` trước. Interface language analyzer cho phép thêm JS/TS/Vue sau.
- So sánh signature base/head, gồm positional, keyword-only, default và variadic parameters.
- Index symbol theo module và revision. Resolve import alias, ghi độ tin cậy khi gặp dynamic dispatch.
- Tìm caller trực tiếp của contract breaking, giới hạn depth 1 và số snippet.
- Cache index theo repository, SHA và phiên bản analyzer.
- Ưu tiên diff, signature cũ/mới, caller bị ảnh hưởng, test và guideline. Ghi metadata phần bị cắt.
- Nếu diff vượt budget, chia theo file/hunk hoặc báo partial. Không âm thầm mất phần diff.

## Ví dụ

```text
calculator.py: calculate_discount(price, rate, min_purchase)
order.py:44: calculate_discount(price, rate)
```

Finding cần phân biệt vị trí lỗi và nguyên nhân thay đổi. Lưu `file_path`, `line_number`, `cause_file`, `cause_line`, `source_sha` và evidence. Chỉ xác nhận lỗi khi resolve được caller và kiểm tra đối số.

## Module đề xuất

| Module | Vai trò |
|---|---|
| context/languages/base.py | Interface analyzer |
| context/languages/python.py | Symbol, signature và call extraction |
| context/symbol_index.py | Index theo revision |
| context/reference_graph.py | Caller và callee |
| context/contract_detector.py | Breaking và compatible changes |
| context/impact_analyzer.py | Caller và evidence |
| context/context_builder.py | Ranking và budget |

## Kiểm thử

Fixture calculator/order phải tìm được caller ngoài diff. Thêm test default argument tương thích, import alias, trùng tên, caller cùng file ở dòng không đổi và giới hạn budget. So sánh Diff Only, Full Context trên fixture nhỏ và Smart Context.
