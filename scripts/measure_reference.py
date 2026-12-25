import fitz, json
ref = "Printing Format.pdf"
doc = fitz.open(ref)
out = {"pages": []}
for pi, page in enumerate(doc):
    xs = set(); ys = set()
    for d in page.get_drawings():
        for item in d.get("items", []):
            if item[0] == "l":
                p0, p1 = item[1], item[2]
                xs.add(round(p0.x,2)); xs.add(round(p1.x,2))
                ys.add(round(p0.y,2)); ys.add(round(p1.y,2))
            elif item[0] == "re":
                r = item[1]
                xs.add(round(r.x0,2)); xs.add(round(r.x1,2))
                ys.add(round(r.y0,2)); ys.add(round(r.y1,2))
    texts = []
    for b in page.get_text("dict")["blocks"]:
        if b.get("type") != 0:
            if b.get("type")==1:
                texts.append({"image": True, "bbox": list(b["bbox"])})
            continue
        for l in b.get("lines", []):
            for s in l.get("spans", []):
                texts.append({"text": s["text"], "bbox": list(s["bbox"]), "size": round(s["size"],2), "font": s["font"], "color": s["color"]})
    out["pages"].append({"page": pi+1, "size": [page.rect.width, page.rect.height], "unique_x": sorted(xs), "unique_y": sorted(ys), "texts": texts})
json.dump(out, open("reference/geometry.json","w"), indent=1, ensure_ascii=False)
print("pages:", len(doc))
for p in out["pages"]:
    print("page", p["page"], "size", p["size"], "unique_x", len(p["unique_x"]), "unique_y", len(p["unique_y"]), "texts", len(p["texts"]))