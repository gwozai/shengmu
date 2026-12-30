"""Run against the local site or pass the deployed site's URL as an argument."""
import sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright


def check(browser, base_url):
    origin = urlparse(base_url).netloc
    page = browser.new_page(viewport={"width": 390, "height": 844})
    errors, unexpected, downloads = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def verify_request(request):
        url = urlparse(request.url)
        if url.scheme in ("data", "blob"):
            return
        if request.method != "GET":
            unexpected.append((request.method, url.hostname))
        if url.netloc == origin:
            if url.path.endswith((".gz", ".tzf", ".onnx")):
                unexpected.append(url.path)
        elif not request.redirected_from:
            if (url.hostname not in ("hf-mirror.com", "huggingface.co")
                    or not url.path.startswith("/TelegramMessenger/TinyASR/resolve/")):
                unexpected.append(url.hostname)
            downloads.append((url.hostname, url.path.split("/")[-1]))

    page.context.on("request", verify_request)
    page.goto(base_url)
    assert page.title() == "QuickASR · 语音转字幕"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.locator("#lang option").count() == 96
    page.click("#help")
    assert "模型与示例音频来源" not in page.inner_text("#body")
    page.click("#close")
    for language in ("en", "ar-EG", "ja-Hira", "bn-multi", "uz-Latin-Russian", "auto"):
        page.select_option("#lang", language)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.select_option("#lang", "zh-Hans")
    assert not downloads, downloads
    page.click("#example")
    page.wait_for_selector("textarea, #retry:visible", timeout=180000)
    print("首次转写请求", downloads)
    assert not page.is_visible("#retry"), page.inner_text("#detail")
    assert {name for host,name in downloads} == {"zh.tzf.gz", "silero_vad.onnx.gz"}
    for name in ("zh.tzf.gz", "silero_vad.onnx.gz"):
        assert next(host for host,n in downloads if n == name) == "hf-mirror.com"
    downloads.clear()
    assert "语音识别模型" in page.input_value("textarea")
    page.fill("textarea", "示例文字")
    page.locator(".times input").first.fill("00:00:00.250")
    page.keyboard.press("Tab")
    for i, fmt in enumerate(("srt", "vtt", "txt")):
        page.click("#export")
        with page.expect_download() as download:
            page.locator(".format").nth(i).click()
        assert download.value.suggested_filename.endswith("." + fmt)
        content = download.value.path().read_text()
        assert "示例文字" in content
        if fmt == "srt":
            assert "00:00:00,250 -->" in content
        elif fmt == "vtt":
            assert content.startswith("WEBVTT\n\n00:00:00.250 -->")
        else:
            assert content.strip() == "示例文字"

    page.reload()
    page.click("#history")
    page.locator(".open").first.click()
    assert page.input_value("textarea") == "示例文字"
    page.click("#back")
    page.set_viewport_size({"width": 1280, "height": 800})
    page.select_option("#lang", "zh-Hant")
    page.set_input_files("#file", Path(__file__).resolve().parents[1] / "web/example.wav")
    page.wait_for_selector("textarea")
    assert "語音識別模型" in page.input_value("textarea")
    assert not downloads, downloads
    page.click("#back")
    page.select_option("#lang", "auto")
    page.set_input_files("#file", Path(__file__).resolve().parents[1] / "web/example.wav")
    page.wait_for_selector("textarea", timeout=120000)
    assert "中文（简体）" in page.inner_text("#info")
    assert "语音识别模型" in page.input_value("textarea")
    assert {name for _, name in downloads} == {"tinylid.bin.gz"}, downloads
    assert not errors, errors
    assert not unexpected, unexpected
    print("语言列表、自动检测、TinyASR、字幕编辑、导出和本地历史记录验证通过。")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch()
        check(browser, sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/")
        browser.close()
