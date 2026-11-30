"""Local image-grounded explanation with immutable grading evidence."""
from .core import explain, template
from .schema import Bundle, Observation, VLMOutput

__all__ = ["explain", "template", "Bundle", "Observation", "VLMOutput"]
