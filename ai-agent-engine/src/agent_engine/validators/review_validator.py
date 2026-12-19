import re
from typing import Any

from agent_engine.context.diff_parser import parse_diff


class ReviewValidator:
    REQUIRED_KEYS = {
        "file_path",
        "line_number",
        "severity",
        "category",
        "title",
        "description",
    }
    ALLOWED_SEVERITY = {"critical", "high", "medium", "low", "info"}
    ALLOWED_CATEGORY = {
        "logic",
        "security",
        "performance",
        "code_quality",
        "best_practice",
    }

    def validate(
        self,
        findings: list[dict[str, Any]],
        context: dict[str, Any] | None = None,
    ) -> list[dict[str, Any]]:
        valid_findings: list[dict[str, Any]] = []
        changed_files = set((context or {}).get("changed_files", []))
        changed_line_numbers: dict[str, list[int]] = (context or {}).get("changed_line_numbers", {})
        added_lines = _added_lines_by_path(str((context or {}).get("diff", "")))

        for finding in findings:
            if not self.REQUIRED_KEYS.issubset(set(finding.keys())):
                continue

            normalized = self._normalize_finding(finding, context)
            if normalized is None:
                continue

            if changed_files and normalized["file_path"] not in changed_files:
                continue

            allowed_lines = changed_line_numbers.get(normalized["file_path"], [])
            if allowed_lines and normalized["line_number"] not in set(allowed_lines):
                continue

            # Evidence must quote text from this exact added line. A finding with
            # plausible wording but no verifiable source anchor is discarded.
            if (context or {}).get("diff"):
                source_line = added_lines.get(normalized["file_path"], {}).get(normalized["line_number"])
                match_kind = _match_evidence(normalized.get("evidence"), source_line)
                if match_kind is None:
                    continue
                normalized["evidence_verified"] = True
                normalized["evidence_match"] = match_kind
                if match_kind == "snippet":
                    normalized["confidence"] = min(float(normalized.get("confidence", 0.7)), 0.7)

            valid_findings.append(normalized)

        return valid_findings

    def _normalize_finding(self, finding: dict[str, Any], context: dict[str, Any] | None = None) -> dict[str, Any] | None:
        severity = str(finding.get("severity", "")).lower().strip()
        if severity not in self.ALLOWED_SEVERITY:
            return None

        category = str(finding.get("category", "")).lower().strip()
        if category not in self.ALLOWED_CATEGORY:
            return None

        line_number = _to_int(finding.get("line_number"))
        if line_number is None or line_number < 1:
            return None

        file_path = str(finding.get("file_path", "")).strip()
        title = str(finding.get("title", "")).strip()
        description = str(finding.get("description", "")).strip()
        if not file_path or not title or not description:
            return None

        confidence = finding.get("confidence")
        if confidence is not None:
            try:
                confidence = float(confidence)
            except (TypeError, ValueError):
                return None
            if not 0.0 <= confidence <= 1.0:
                return None
        evidence = _optional_text(finding.get("evidence"))
        if context and context.get("diff") and not evidence:
            return None

        return {
            "reviewer": str(finding.get("reviewer") or category),
            "file_path": file_path,
            "line_number": line_number,
            "severity": severity,
            "category": category,
            "title": title,
            "description": description,
            "recommendation": _optional_text(finding.get("recommendation")),
            "suggested_fix": _optional_text(finding.get("suggested_fix")),
            "evidence": evidence,
            **({"confidence": confidence} if confidence is not None else {}),
        }


def _added_lines_by_path(diff: str) -> dict[str, dict[int, str]]:
    parsed = parse_diff(diff)
    result: dict[str, dict[int, str]] = {}
    for file in parsed.files:
        if not file.path or file.is_binary:
            continue
        lines = result.setdefault(file.path, {})
        for hunk in file.hunks:
            for item in hunk.lines:
                if item.kind == "added" and item.new_line is not None:
                    lines[item.new_line] = item.content
    return result


def _match_evidence(evidence: str | None, source_line: str | None) -> str | None:
    if not evidence or not source_line:
        return None
    quoted = _normalize_code(evidence)
    source = _normalize_code(source_line)
    if not quoted or not source:
        return None
    if quoted == source:
        return "exact_line"
    # Permit a precise code fragment embedded in the evidence text, while
    # rejecting generic prose and very short tokens that match by coincidence.
    if len(quoted) >= 8 and quoted in source:
        return "snippet"
    for fragment in re.findall(r"[A-Za-z_$][\w$]*(?:\s*\([^()\n]{1,120}\))?", evidence):
        normalized = _normalize_code(fragment)
        if len(normalized) >= 8 and normalized in source:
            return "snippet"
    if len(source) >= 8 and source in quoted:
        return "exact_line"
    return None


def _normalize_code(value: str) -> str:
    return " ".join(value.strip().strip("`\"'").split())


def _to_int(raw_value: Any) -> int | None:
    try:
        return int(raw_value)
    except (TypeError, ValueError):
        return None


def _optional_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text if text else None
