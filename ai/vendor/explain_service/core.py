from __future__ import annotations

import hashlib
import json
import math
import time
from .schema import Bundle, VLMOutput


def digest(bundle):
    return hashlib.sha256(json.dumps(bundle.model_dump(mode="json"), sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def quadrant(point, size, temporal_side=None):
    x, y = point
    w, h = size
    vertical = "superior" if y < h / 2 else "inferior"
    side = "left" if x < w / 2 else "right"
    if temporal_side:
        return vertical + ("-temporal" if side == temporal_side else "-nasal")
    return ("top" if y < h / 2 else "bottom") + "-" + side


def inside(point, polygon):
    """Ray casting including polygon boundary; all coordinates are native pixels."""
    x, y = point
    odd = False
    for (ax, ay), (bx, by) in zip(polygon, polygon[1:] + polygon[:1]):
        cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax)
        if abs(cross) < 1e-6 and min(ax, bx) <= x <= max(ax, bx) and min(ay, by) <= y <= max(ay, by):
            return True
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            odd = not odd
    return odd


def validate(observation, bundle):
    o, b = observation, bundle
    refs, reasons = [], []
    status, location = "unsupported", None
    if o.point is not None:
        x, y = o.point
        if not (0 <= x < b.image_size[0] and 0 <= y < b.image_size[1]):
            return dict(status="contradicted", evidence_refs=[], location=None, reasons=["outside_image"])
        location = quadrant(o.point, b.image_size, b.temporal_side)
        if o.location in ("near_disc", "near_macula"):
            mark = b.landmarks.get(o.location)
            if not mark or math.dist(o.point, mark.point) > mark.radius:
                return dict(status="unsupported", evidence_refs=[], location=location, reasons=["unverified_landmark_location"])
            location = o.location
        elif o.location and o.location != location:
            return dict(status="contradicted", evidence_refs=[], location=location, reasons=["quadrant_point_mismatch"])
    elif o.location:
        reasons.append("location_requires_point")
    d = b.lesions[o.lesion_type]
    hit_reviews = [r for r in b.reviewer if r.lesion_type == o.lesion_type and o.point is not None and r.polygon and inside(o.point, r.polygon)]
    if hit_reviews:
        votes = {r.action != "reject" for r in hit_reviews}
        refs += ["reviewer." + r.id for r in hit_reviews]
        if len(votes) > 1:
            reasons.append("reviewer_conflict")
            status = "contradicted"
        else:
            status = "supported" if o.present in votes else "contradicted"
            reasons.append("reviewer_region_agreement" if status == "supported" else "reviewer_region_disagreement")
    elif o.present and d.state == "none":
        status = "contradicted"
        refs.append("lesions." + o.lesion_type)
        reasons.append("detector_reports_none_not_proof_of_absence")
    elif o.present and o.point is not None and any(inside(o.point, p) for p in d.polygons):
        status = "supported"
        refs.append("lesions." + o.lesion_type)
        reasons.append("detector_region_corroboration_not_ground_truth")
    elif not o.present and d.state == "found":
        status = "contradicted"
        refs.append("lesions." + o.lesion_type)
        reasons.append("detector_disagreement")
    else:
        reasons.append("no_independent_region_support" if o.present else "absence_not_verified")
    if reasons and "location_requires_point" in reasons:
        status = "unsupported"
    if o.point is not None and not hit_reviews:
        per_class = b.uncertainty.get("per_class", {}).get(o.lesion_type, [])
        regions = per_class.get("regions", []) if isinstance(per_class, dict) else per_class
        if any(r.get("score", 0) >= .7 and r.get("polygon") and inside(o.point, r["polygon"]) for r in regions):
            if status == "supported":
                status = "unsupported"
            reasons.append("high_regional_uncertainty")
    return dict(status=status, evidence_refs=refs, location=location, reasons=reasons)


def evidence_claims(b):
    out = []
    if b.grader.grade is not None:
        out.append(dict(type="grade", grade=b.grader.grade, score=b.grader.score, text=f"Grader predicts grade {b.grader.grade}.", source="grader", status="supported", evidence_refs=["grader.grade", "grader.score", "grader.cutoff_provenance"]))
    for k, d in b.lesions.items():
        out.append(dict(type="lesion_state", lesion_type=k, state=d.state, count=d.count, text=f"{k}: {d.state}; count={d.count}.", source="detector", status="supported", evidence_refs=["lesions." + k]))
    for r in b.reviewer:
        out.append(dict(type="review", lesion_type=r.lesion_type, action=r.action, text=f"{r.lesion_type}: reviewer {r.action}.", source="reviewer", status="supported", evidence_refs=["reviewer." + r.id]))
    return out


def render(b, claims, abstained, lang):
    vi = lang == "vi"
    g = b.grader
    if g.grade is None:
        lines = ["Grader: chưa có kết quả phân độ." if vi else "Grader: grade unavailable."]
    else:
        lines = [(f"Grader dự đoán mức {g.grade}" if vi else f"Grader predicts grade {g.grade}") + (f" (score {g.score:.3f})." if g.score is not None else ".")]
    lines.append(("Nguồn ngưỡng: " if vi else "Cutoff provenance: ") + (g.cutoff_provenance or ("chưa có" if vi else "unavailable")) + ".")
    found = [f"{k} ×{d.count if d.count is not None else '?'}" for k, d in b.lesions.items() if d.state == "found"]
    none = [k for k, d in b.lesions.items() if d.state == "none"]
    unknown = [k for k, d in b.lesions.items() if d.state == "not_assessed"]
    lines.append(("Bộ dò nghi ngờ: " if vi else "Detector suspects: ") + (", ".join(found) or ("chưa có" if vi else "none reported")) + ".")
    if none:
        lines.append(("Bộ dò không phát hiện (không chứng minh vắng mặt): " if vi else "Detector found none (does not prove absence): ") + ", ".join(none) + ".")
    if unknown:
        lines.append(("Chưa đánh giá: " if vi else "Not assessed: ") + ", ".join(unknown) + ".")
    reviewed = [r.lesion_type + ": " + ({"confirm": "xác nhận", "add": "bổ sung", "reject": "bác bỏ"}[r.action] if vi else r.action) for r in b.reviewer]
    lines.append(("Người duyệt: " if vi else "Reviewer: ") + (", ".join(reviewed) or ("chưa có xác nhận" if vi else "no confirmed evidence")) + ".")
    obs = [c for c in claims if c["source"] == "vlm_observation"]
    for c in obs[:8]:
        name = c["lesion_type"]
        loc = " (" + c["location"] + ")" if c.get("location") else ""
        assertion = name if c["present"] else (("không thấy " if vi else "does not see ") + name)
        qualifier = ("được evidence hỗ trợ, chưa xác nhận lâm sàng" if vi else "corroborated by evidence, not clinically confirmed") if c["status"] == "supported" else ("chưa xác minh; cần xem lại" if vi else "unverified; review required")
        lines.append(("Quan sát VLM: " if vi else "VLM observation: ") + assertion + loc + "; " + qualifier + ".")
    if b.concept_grade is not None:
        lines.append((f"Quy tắc concept cho mức {b.concept_grade}; đây là pipeline riêng với grader." if vi else f"Concept rule outputs grade {b.concept_grade}; this is separate from the grader."))
    if b.rule_trace:
        # Rule text is server-owned evidence, never generated prose or causal evidence about CNN.
        lines.append(("Trace quy tắc: " if vi else "Concept rule trace: ") + " | ".join(b.rule_trace[:5]))
    if b.attention:
        lines.append("Bản đồ Equal biểu diễn chú ý, không xác nhận tổn thương." if vi else "Equal attention is an attribution overlay, not lesion confirmation.")
    if b.uncertainty:
        lines.append("Có dữ liệu bất định theo vùng; cần ưu tiên xem lại." if vi else "Regional uncertainty is available for review prioritization.")
    if abstained:
        lines.append("Chưa đủ bằng chứng nhất quán để kết luận từ ảnh; cần người duyệt." if vi else "Abstaining from an image conclusion: evidence is missing or conflicting; reviewer needed.")
    lines.append("Chỉ hỗ trợ quyết định; không thay thế đánh giá lâm sàng." if vi else "Decision support only; does not replace clinical assessment.")
    return "\n\n".join(lines)


def assemble(b, output, model, lang="en", latency_ms=0, error=None):
    claims = evidence_claims(b)
    for o in output.claims:
        c = o.model_dump(mode="json")
        c.update(validate(o, b))
        c["text"] = f"VLM {'observes' if o.present else 'does not see'} {o.lesion_type}."
        claims.append(c)
    missing = b.grader.grade is None or not b.grader.cutoff_provenance or any(d.state == "not_assessed" for d in b.lesions.values())
    conflicts = [c for c in claims if c["source"] == "vlm_observation" and c["status"] != "supported"]
    detector_review_conflict = any(r.action == "reject" and any(inside(pt, r.polygon) for poly in b.lesions[r.lesion_type].polygons for pt in poly) for r in b.reviewer if r.polygon)
    reviewer_conflict = any(a.lesion_type == c.lesion_type and (a.action == "reject") != (c.action == "reject") and a.polygon and c.polygon and (any(inside(pt, c.polygon) for pt in a.polygon) or any(inside(pt, a.polygon) for pt in c.polygon)) for i, a in enumerate(b.reviewer) for c in b.reviewer[i+1:])
    abstained = bool(error or output.abstained or missing or conflicts or output.conflicts or detector_review_conflict or reviewer_conflict or (b.concept_grade is not None and b.grader.grade is not None and b.concept_grade != b.grader.grade))
    if model not in ("template", "fake-vlm") and not output.claims:
        abstained = True
    answer = render(b, claims, abstained, lang)
    if output.conflicts:
        line = ("Bất đồng VLM–bộ dò (cần xem lại): " if lang == "vi" else "VLM–detector conflict (review required): ") + ", ".join(c.lesion_type + ": " + c.kind for c in output.conflicts)
        lines = answer.split("\n\n")
        answer = "\n\n".join(lines[:-1] + [line, lines[-1]])
    return dict(answer_markdown=answer, abstained=abstained, model=model, latency_ms=round(latency_ms, 2), claims=claims, bundle_digest=digest(b), conflicts=[c.model_dump() for c in output.conflicts], error=error,
                grade=b.grader.grade, validation_scope="Bundle corroboration and geometry; not clinical truth or visual verification.")


def template(bundle, lang="en"):
    b = bundle if isinstance(bundle, Bundle) else Bundle.model_validate(bundle)
    return assemble(b, VLMOutput(), "template", lang)


def explain(bundle, image, backend, lang="en", question=None, mode="grounded", auxiliary_images=None):
    b = bundle if isinstance(bundle, Bundle) else Bundle.model_validate(bundle)
    if image.size != b.image_size:
        raise ValueError("bundle image_size does not match fundus image")
    start = time.perf_counter()
    error = None
    try:
        output = backend.observe(image, b, question=question, mode=mode, auxiliary_images=auxiliary_images)
        if not isinstance(output, VLMOutput):
            output = VLMOutput.model_validate(output)
    except Exception as exc:
        output = VLMOutput(abstained=True)
        # Do not leak paths, patient content, prompt or provider responses through HTTP.
        error = type(exc).__name__
    return assemble(b, output, backend.name, lang, (time.perf_counter() - start) * 1000, error)
