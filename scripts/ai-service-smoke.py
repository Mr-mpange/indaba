import os
import sys
from unittest.mock import AsyncMock, patch

os.environ.setdefault("AI_SERVICE_TOKEN", "smoke-token")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "ai-service"))

from fastapi.testclient import TestClient

from app.main import _chat_endpoint, _chat_payload, _embedding_endpoint, _provider_headers, _provider_requires_token, app, assert_safe_provider_url


def main() -> None:
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.post("/v1/product-requirements", json={"text": "source 100 steel bolts"}).status_code == 401
    headers = {"x-ai-service-token": "smoke-token"}
    product = client.post("/v1/product-requirements", headers=headers, json={"text": "source 100 steel bolts"})
    assert product.status_code == 200
    assert product.json()["processing_status"] == "provider_unavailable"
    assert client.post("/v1/product-requirements", headers=headers, json={}).status_code == 422
    assert client.post("/v1/product-requirements", headers=headers, json={"content_type": "image/png", "content_base64": "bm90LWltYWdl"}).status_code == 422
    assert client.post("/v1/transcribe", headers=headers, json={"content_type": "audio/wav", "content_base64": "%%%%"}).status_code == 422
    assert client.post("/v1/receipt-extraction", headers=headers, json={"document_id": "d1", "content_type": "application/pdf", "object_key": "org/receipts/r.pdf", "content_base64": "bm90LXBkZg=="}).status_code == 422
    identity = client.post("/v1/translate", headers=headers, json={"text": "TZS 1000", "source_language": "en", "target_language": "en"})
    assert identity.status_code == 200 and identity.json()["translation"] == "TZS 1000"
    embedding = client.post("/v1/embed", headers=headers, json={"texts": ["warehouse capacity"]})
    assert embedding.status_code == 200
    assert embedding.json()["processing_status"] == "provider_unavailable"
    assert client.post("/v1/copilot/stream", json={"question": "status", "context": {}}).status_code == 401
    stream = client.post("/v1/copilot/stream", headers=headers, json={"question": "status", "context": {}})
    assert stream.status_code == 200 and '"processing_status": "provider_unavailable"' in stream.text
    copilot = client.post("/v1/copilot", headers=headers, json={"question": "status", "context": {}})
    assert copilot.status_code == 200
    assert copilot.json()["processing_status"] == "provider_unavailable"
    assert copilot.json()["error"] == "No Copilot provider is configured. Add a provider API key and assign it to Copilot."
    with patch("app.main._provider_copilot", new=AsyncMock(return_value=("Records show 2 suppliers.", "test-model", None, None))):
        answered = client.post("/v1/copilot", headers=headers, json={"question": "How many suppliers?", "context": {}})
    assert answered.status_code == 200
    assert answered.json()["answer"] == "Records show 2 suppliers."
    assert answered.json()["processing_status"] == "answered"
    os.environ["AI_PROVIDER_KIND"] = "ollama"
    assert _chat_endpoint("http://127.0.0.1:11434") == "http://127.0.0.1:11434/api/chat"
    assert _chat_payload("llama3", [{"role": "user", "content": "ping"}])["stream"] is False
    assert _chat_payload("llama3", [{"role": "user", "content": "ping"}], provider_kind="ollama", stream=True)["stream"] is True
    assert _embedding_endpoint("http://127.0.0.1:11434", "ollama") == "http://127.0.0.1:11434/api/embeddings"
    assert _embedding_endpoint("https://api.example.com", "openai_compatible") == "https://api.example.com/v1/embeddings"
    assert _provider_requires_token("ollama") is False
    assert _provider_requires_token("openai-compatible") is True
    assert _provider_headers(None) == {}
    with patch("app.main.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("127.0.0.1", 443))]):
        try:
            assert_safe_provider_url("https://provider.example.com")
            raise AssertionError("public hostname resolving to loopback must be rejected")
        except ValueError:
            pass
    assert_safe_provider_url("http://127.0.0.1:11434")
    try:
        assert_safe_provider_url("https://provider.internal")
        raise AssertionError("internal provider hostname must be rejected")
    except ValueError:
        pass
    os.environ.pop("AI_PROVIDER_KIND", None)
    print("FASTAPI_SMOKE_OK provider_inference=UNAVAILABLE")


if __name__ == "__main__":
    main()
