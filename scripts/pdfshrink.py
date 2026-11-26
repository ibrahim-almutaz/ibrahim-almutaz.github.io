"""ضغط ملفات PDF وقت البناء مع الحفاظ على الوضوح:
- الخطوط والنصوص ما تُلمس أبداً (عشان العربية تبقى سليمة).
- الصور الكبيرة فقط تُصغَّر إلى 2000 بكسل للضلع الأطول (وضوح ممتاز للقراءة والطباعة العادية) بجودة JPEG 82.
- ضغط بنية الملف بدون فقد.
- النسخة المضغوطة تُعتمد فقط إذا وفّرت 8٪ على الأقل، وإلا يبقى الملف الأصلي.
الملف الأصلي في المستودع لا يتغير؛ النسخة المضغوطة هي اللي تُنشر في الموقع."""
import io, hashlib, pathlib, shutil

MAX_SIDE = 2000
JPEG_Q = 82
MIN_SAVING = 0.08


def _shrink_images(pdf, pikepdf, Image):
    done = set()
    for page in pdf.pages:
        try:
            imgs = page.get_images() if hasattr(page, "get_images") else page.images
        except Exception:
            continue
        for _, obj in imgs.items():
            try:
                og = obj.objgen
                if og in done: continue
                done.add(og)
                if obj.get("/ImageMask") or obj.get("/SMask") is not None or obj.get("/Mask") is not None:
                    continue
                if int(obj.get("/BitsPerComponent", 8)) != 8:
                    continue
                pim = pikepdf.PdfImage(obj)
                w, h = pim.width, pim.height
                if max(w, h) <= MAX_SIDE:
                    continue
                pil = pim.as_pil_image()
                if pil.mode not in ("RGB", "L"):
                    if pil.mode == "CMYK":
                        continue  # الحفاظ على ألوان الطباعة كما هي
                    pil = pil.convert("RGB")
                scale = MAX_SIDE / max(w, h)
                pil = pil.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
                buf = io.BytesIO()
                pil.save(buf, "JPEG", quality=JPEG_Q, optimize=True, progressive=False)
                data = buf.getvalue()
                if len(data) >= len(obj.read_raw_bytes()):
                    continue
                obj.write(data, filter=pikepdf.Name("/DCTDecode"))
                obj.Width, obj.Height = pil.size[0], pil.size[1]
                obj.ColorSpace = pikepdf.Name("/DeviceRGB" if pil.mode == "RGB" else "/DeviceGray")
                obj.BitsPerComponent = 8
                for k in ("/DecodeParms", "/Decode"):
                    if k in obj: del obj[k]
            except Exception:
                continue


def shrink(src: pathlib.Path, dst: pathlib.Path, cache_dir: pathlib.Path) -> int:
    """يكتب النسخة المنشورة في dst ويرجع حجمها. يستخدم مجلد كاش حتى لا يُعاد ضغط نفس الملف."""
    data = src.read_bytes()
    key = hashlib.sha256(data).hexdigest()[:32]
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached = cache_dir / (key + ".pdf")
    skip = cache_dir / (key + ".orig")
    dst.parent.mkdir(parents=True, exist_ok=True)
    if cached.exists():
        shutil.copyfile(cached, dst); return cached.stat().st_size
    if skip.exists():
        shutil.copyfile(src, dst); return len(data)
    try:
        import pikepdf
        from PIL import Image
        with pikepdf.open(io.BytesIO(data)) as pdf:
            _shrink_images(pdf, pikepdf, Image)
            out = io.BytesIO()
            pdf.save(out, compress_streams=True, recompress_flate=True,
                     object_stream_mode=pikepdf.ObjectStreamMode.generate, linearize=True)
        new = out.getvalue()
    except Exception:
        new = b""
    if new and len(new) <= len(data) * (1 - MIN_SAVING):
        cached.write_bytes(new); dst.write_bytes(new); return len(new)
    skip.write_bytes(b""); shutil.copyfile(src, dst); return len(data)
