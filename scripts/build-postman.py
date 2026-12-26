"""Generates postman/Archive-API.postman_collection.json.
Run the folders top to bottom (or "Run collection"): each request saves the ids the next ones need."""
import json, pathlib

def save(*pairs):
    """Test script: check status 2xx and store fields of the JSON answer into collection variables."""
    lines = ['pm.test("status 2xx", () => pm.expect(pm.response.code).to.be.within(200, 299));', "const r = pm.response.json();"]
    for var, expr in pairs:
        lines.append(f'pm.collectionVariables.set("{var}", {expr});')
    return lines

def expect(code):
    return [f'pm.test("status {code}", () => pm.response.to.have.status({code}));']

def req(name, method, path, body=None, tests=None, auth=True, pre=None, desc=None, token="token"):
    url = "{{baseUrl}}" + path
    path_parts, _, query = path.partition("?")
    item = {
        "name": name,
        "request": {
            "method": method,
            "header": [{"key": "Content-Type", "value": "application/json"}] if body is not None else [],
            "url": {
                "raw": url, "host": ["{{baseUrl}}"], "path": [p for p in path_parts.strip("/").split("/")],
                **({"query": [{"key": k, "value": v} for k, v in (q.split("=", 1) for q in query.split("&"))]} if query else {}),
            },
        },
        "event": [],
    }
    if desc:
        item["request"]["description"] = desc
    if body is not None:
        item["request"]["body"] = {"mode": "raw", "raw": json.dumps(body, indent=2, ensure_ascii=False), "options": {"raw": {"language": "json"}}}
    if not auth:
        item["request"]["auth"] = {"type": "noauth"}
    elif token != "token":
        item["request"]["auth"] = {"type": "bearer", "bearer": [{"key": "token", "value": "{{" + token + "}}", "type": "string"}]}
    if tests:
        item["event"].append({"listen": "test", "script": {"type": "text/javascript", "exec": tests}})
    if pre:
        item["event"].append({"listen": "prerequest", "script": {"type": "text/javascript", "exec": pre}})
    return item

def folder(name, desc, items):
    return {"name": name, "description": desc, "item": items}

PW = "Archives-2026!"
due = ['const d = new Date(Date.now() + 7 * 864e5); pm.collectionVariables.set("loanDue", d.toISOString());']

collection = {
    "info": {
        "name": "Archive API",
        "description": (
            "Every endpoint of the physical-archive API, in an order that works top to bottom.\n\n"
            "1. Start the API (`npm start`), check `baseUrl`.\n"
            "2. Run the collection (Runner) or click through the folders in order.\n"
            "Each request saves the ids that the next ones use (collection variables). "
            "`0 · Setup` creates a fresh tenant each time, so you can run it again.\n\n"
            "Requests named `✗ …` are expected to be refused: they show the business rules."
        ),
        "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    "auth": {"type": "bearer", "bearer": [{"key": "token", "value": "{{token}}", "type": "string"}]},
    "variable": [{"key": "baseUrl", "value": "http://localhost:3000"}, {"key": "password", "value": PW}],
    "item": [
        folder("0 · Setup and login", "Create a customer (tenant) with its admin, log in, create organisations and users.", [
            req("Setup tenant + admin", "POST", "/setup",
                {"name": "Cabinet Demo", "slug": "{{tenantSlug}}", "adminEmail": "admin@demo.ma", "adminName": "Y. Idrissi", "adminPassword": "{{password}}"},
                save(("tenantId", "r.tenantId")), auth=False,
                pre=['pm.collectionVariables.set("tenantSlug", "cabinet-" + Date.now());']),
            req("Login admin", "POST", "/auth/login",
                {"tenantSlug": "{{tenantSlug}}", "email": "admin@demo.ma", "password": "{{password}}"},
                save(("token", "r.accessToken")), auth=False),
            req("✗ Login with a wrong password", "POST", "/auth/login",
                {"tenantSlug": "{{tenantSlug}}", "email": "admin@demo.ma", "password": "wrong-password"}, expect(401), auth=False),
            req("Me", "GET", "/auth/me", tests=save()),
            req("Create organisation Nova", "POST", "/organisations", {"name": "Nova"}, save(("novaId", "r.id"))),
            req("Create organisation GX", "POST", "/organisations", {"name": "GX"}, save(("gxId", "r.id"))),
            req("Create the firm itself (internal)", "POST", "/organisations", {"name": "Cabinet (interne)", "isInternal": True}, save()),
            req("List organisations", "GET", "/organisations", tests=save()),
            req("Create archivist user", "POST", "/users",
                {"email": "archiviste@demo.ma", "fullName": "S. Alaoui", "role": "archivist", "password": "{{password}}"}, save(("archivistId", "r.id"))),
            req("Create viewer user", "POST", "/users",
                {"email": "lecteur@demo.ma", "fullName": "K. Tazi", "role": "viewer", "password": "{{password}}"}, save(("viewerId", "r.id"))),
            req("List users", "GET", "/users", tests=save()),
            req("Give archivist access to GX (manage)", "POST", "/access",
                {"userId": "{{archivistId}}", "organisationId": "{{gxId}}", "level": "manage"}, save()),
            req("Give viewer read access to Nova", "POST", "/access",
                {"userId": "{{viewerId}}", "organisationId": "{{novaId}}", "level": "read"}, save()),
            req("List access", "GET", "/access", tests=save()),
            req("Login archivist", "POST", "/auth/login",
                {"tenantSlug": "{{tenantSlug}}", "email": "archiviste@demo.ma", "password": "{{password}}"},
                save(("archivistToken", "r.accessToken")), auth=False),
            req("Login viewer", "POST", "/auth/login",
                {"tenantSlug": "{{tenantSlug}}", "email": "lecteur@demo.ma", "password": "{{password}}"},
                save(("viewerToken", "r.accessToken")), auth=False),
            req("Organisations seen by the archivist (only GX)", "GET", "/organisations", token="archivistToken",
                tests=save() + ['pm.test("only GX", () => pm.expect(r.map(o => o.name)).to.eql(["GX"]));']),
        ]),
        folder("1 · Physical tree", "Levels, rooms, shelves, boxes with QR, bureau d'ordre, scan, move.", [
            req("Level: room", "POST", "/level-types", {"name": "Salle", "depth": 0}, save(("roomLevelId", "r.id"))),
            req("Level: shelf", "POST", "/level-types", {"name": "Étagère", "depth": 1}, save(("shelfLevelId", "r.id"))),
            req("Level: box (holds folders)", "POST", "/level-types", {"name": "Boîte", "depth": 2, "canHoldDocuments": True}, save(("boxLevelId", "r.id"))),
            req("List levels", "GET", "/level-types", tests=save()),
            req("Room S1", "POST", "/nodes", {"levelTypeId": "{{roomLevelId}}", "cote": "S1", "label": "Salle 1"}, save(("roomId", "r.id"))),
            req("Shelf S1-E05 (capacity 3)", "POST", "/nodes",
                {"parentId": "{{roomId}}", "levelTypeId": "{{shelfLevelId}}", "cote": "S1-E05", "capacity": 3}, save(("shelfE05Id", "r.id"))),
            req("Shelf S1-E06 (capacity 2)", "POST", "/nodes",
                {"parentId": "{{roomId}}", "levelTypeId": "{{shelfLevelId}}", "cote": "S1-E06", "capacity": 2}, save(("shelfE06Id", "r.id"))),
            req("Box S1-E05-B03 for Nova (with QR)", "POST", "/nodes",
                {"parentId": "{{shelfE05Id}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{novaId}}", "cote": "S1-E05-B03", "withQr": True},
                save(("boxB03Id", "r.id"), ("boxB03Qr", "r.qrCode"))),
            req("Box S1-E05-B04 for Nova (with QR)", "POST", "/nodes",
                {"parentId": "{{shelfE05Id}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{novaId}}", "cote": "S1-E05-B04", "withQr": True},
                save(("boxB04Id", "r.id"), ("boxB04Qr", "r.qrCode"))),
            req("Box S1-E05-G01 for GX (with QR)", "POST", "/nodes",
                {"parentId": "{{shelfE05Id}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{gxId}}", "cote": "S1-E05-G01", "withQr": True},
                save(("boxG01Id", "r.id"), ("boxG01Qr", "r.qrCode"))),
            req("✗ Fourth box on a full shelf", "POST", "/nodes",
                {"parentId": "{{shelfE05Id}}", "levelTypeId": "{{boxLevelId}}", "cote": "S1-E05-B99"}, expect(400)),
            req("Bureau d'ordre (transit)", "POST", "/nodes",
                {"levelTypeId": "{{roomLevelId}}", "kind": "transit", "cote": "BUREAU-ORDRE", "label": "Bureau d'ordre"}, save(("bureauId", "r.id"))),
            req("Virtual box for a big register", "POST", "/nodes",
                {"parentId": "{{shelfE06Id}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{novaId}}", "kind": "virtual", "cote": "S1-E06-V01", "label": "Registre des inscriptions"}, save()),
            req("Structure: rename a level", "PATCH", "/level-types/{{shelfLevelId}}", {"name": "Étagère"}, save()),
            req("Structure: insert a level Armoire above Étagère", "POST", "/level-types", {"name": "Armoire", "beforeLevelId": "{{shelfLevelId}}"},
                save(("armoireLevelId", "r.id"))),
            req("Structure: Armoire A1 in S1", "POST", "/nodes", {"parentId": "{{roomId}}", "levelTypeId": "{{armoireLevelId}}", "cote": "S1-A01", "label": "Armoire 1"},
                save(("armoireId", "r.id"))),
            req("Structure: rename the armoire", "PATCH", "/nodes/{{armoireId}}", {"label": "Armoire forte", "capacity": 4}, save()),
            req("Room plan: armoire against the east wall, slid down a little", "PATCH", "/nodes/{{armoireId}}",
                {"layout": {"face": "f2", "order": 1, "offset": 30}}, save()),
            req("✗ Room plan: unknown wall", "PATCH", "/nodes/{{armoireId}}", {"layout": {"face": "f9", "order": 1}}, expect(400)),
            req("Room plan: back to automatic placement", "PATCH", "/nodes/{{armoireId}}", {"layout": None}, save()),
            req("✗ Structure: a box at the root", "POST", "/nodes", {"levelTypeId": "{{boxLevelId}}", "organisationId": "{{novaId}}", "cote": "TOP"}, expect(400)),
            req("✗ Structure: delete a level still used", "DELETE", "/level-types/{{armoireLevelId}}", tests=expect(400)),
            req("Structure: delete the empty armoire", "DELETE", "/nodes/{{armoireId}}", tests=save()),
            req("Structure: delete the unused level", "DELETE", "/level-types/{{armoireLevelId}}", tests=save()),
            req("Whole tree", "GET", "/nodes/tree", tests=save()),
            req("✗ Viewer cannot create a node", "POST", "/nodes", {"levelTypeId": "{{roomLevelId}}", "cote": "NOPE"}, expect(403), token="viewerToken"),
            req("✗ Archivist (GX only) cannot create a Nova box", "POST", "/nodes",
                {"parentId": "{{roomId}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{novaId}}", "cote": "S1-NOVA-X"}, expect(404), token="archivistToken",
                desc="Without access to Nova, the archivist gets 404, as if Nova did not exist."),
        ]),
        folder("2 · Document types and classification", "Custom fields, expected pieces, retention; the plan de classement.", [
            req("Type: Inscription (fields + pieces + 10 years)", "POST", "/document-types", {
                "name": "Inscription",
                "fields": [
                    {"key": "nom_eleve", "label": "Nom de l'élève", "dataType": "text", "required": True},
                    {"key": "classe", "label": "Classe", "dataType": "select", "required": True, "options": ["1re bac", "2e bac"]},
                    {"key": "date_inscription", "label": "Date d'inscription", "dataType": "date"},
                ],
                "requiredPieces": [{"label": "Acte de naissance"}, {"label": "Bulletin"}, {"label": "Diplôme du collège", "mandatory": False}],
                "retention": {"keepYears": 10, "finalAction": "review", "legalBasis": "Règlement intérieur"},
            }, save(("typeInscriptionId", "r.id"))),
            req("Type: Facture (1 year, then destroy)", "POST", "/document-types", {
                "name": "Facture",
                "fields": [{"key": "montant", "label": "Montant", "dataType": "number", "required": True}],
                "retention": {"keepYears": 1, "finalAction": "destroy"},
            }, save(("typeFactureId", "r.id"))),
            req("Get type Inscription (full)", "GET", "/document-types/{{typeInscriptionId}}", tests=save()),
            req("List types", "GET", "/document-types", tests=save()),
            req("Plan: Nova root", "POST", "/classification", {"organisationId": "{{novaId}}", "code": "NV", "label": "Nova"}, save(("planNovaId", "r.id"))),
            req("Plan: Nova › Inscriptions", "POST", "/classification",
                {"organisationId": "{{novaId}}", "parentId": "{{planNovaId}}", "code": "NV.INS", "label": "Inscriptions"}, save(("planNovaInsId", "r.id"))),
            req("Plan: GX root", "POST", "/classification", {"organisationId": "{{gxId}}", "code": "GX", "label": "GX"}, save(("planGxId", "r.id"))),
            req("Plan tree of Nova", "GET", "/classification?organisationId={{novaId}}", tests=save()),
        ]),
        folder("3 · Folders", "Create folders; metadata, box and plan are checked.", [
            req("Folder INS-152 (Nova)", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{boxB03Id}}", "documentTypeId": "{{typeInscriptionId}}", "classificationId": "{{planNovaInsId}}",
                "cote": "INS-152", "series": "INS-2025", "number": 152, "documentDate": "2025-09-02",
                "metadata": {"nom_eleve": "Salma Bennani", "classe": "2e bac", "date_inscription": "2025-09-02"},
            }, save(("docId", "r.id"))),
            req("Folder INS-153 (Nova)", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{boxB03Id}}", "documentTypeId": "{{typeInscriptionId}}",
                "cote": "INS-153", "series": "INS-2025", "number": 153, "metadata": {"nom_eleve": "Omar El Fassi", "classe": "1re bac"},
            }, save(("doc2Id", "r.id"))),
            req("✗ Metadata: value not in the list", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{boxB03Id}}", "documentTypeId": "{{typeInscriptionId}}",
                "cote": "INS-X1", "metadata": {"nom_eleve": "Test", "classe": "3e"},
            }, expect(400)),
            req("✗ Folder on a shelf instead of a box", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{shelfE05Id}}", "documentTypeId": "{{typeInscriptionId}}",
                "cote": "INS-X2", "metadata": {"nom_eleve": "Test", "classe": "2e bac"},
            }, expect(400)),
            req("✗ Nova folder in a GX box", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{boxG01Id}}", "documentTypeId": "{{typeInscriptionId}}",
                "cote": "INS-X3", "metadata": {"nom_eleve": "Test", "classe": "2e bac"},
            }, expect(400)),
            req("✗ Same series and number twice", "POST", "/documents", {
                "organisationId": "{{novaId}}", "nodeId": "{{boxB03Id}}", "documentTypeId": "{{typeInscriptionId}}",
                "cote": "INS-152-bis", "series": "INS-2025", "number": 152, "metadata": {"nom_eleve": "X", "classe": "1re bac"},
            }, expect(409)),
            req("Invoice GX-F-1 (2020, archivist)", "POST", "/documents", {
                "organisationId": "{{gxId}}", "nodeId": "{{boxG01Id}}", "documentTypeId": "{{typeFactureId}}",
                "cote": "GX-F-1", "documentDate": "2020-01-10", "metadata": {"montant": 1000},
            }, save(("gxDoc1Id", "r.id")), token="archivistToken"),
            req("Invoice GX-F-2 (2020, archivist)", "POST", "/documents", {
                "organisationId": "{{gxId}}", "nodeId": "{{boxG01Id}}", "documentTypeId": "{{typeFactureId}}",
                "cote": "GX-F-2", "documentDate": "2020-03-10", "metadata": {"montant": 2000},
            }, save(("gxDoc2Id", "r.id")), token="archivistToken"),
            req("Invoice GX-F-3 (2021, archivist)", "POST", "/documents", {
                "organisationId": "{{gxId}}", "nodeId": "{{boxG01Id}}", "documentTypeId": "{{typeFactureId}}",
                "cote": "GX-F-3", "documentDate": "2021-05-10", "metadata": {"montant": 3000},
            }, save(("gxDoc3Id", "r.id")), token="archivistToken"),
            req("Folder card INS-152 (pieces + history)", "GET", "/documents/{{docId}}", tests=save(
                ("pieceActeId", 'r.pieces.find(p => p.label === "Acte de naissance").id'),
                ("pieceBulletinId", 'r.pieces.find(p => p.label === "Bulletin").id'),
                ("pieceDiplomeId", 'r.pieces.find(p => p.label === "Diplôme du collège").id'),
            )),
            req("List folders", "GET", "/documents", tests=save()),
            req("List incomplete folders of Nova", "GET", "/documents?organisationId={{novaId}}&incomplete=true", tests=save()),
            req("✗ Archivist cannot see a Nova folder", "GET", "/documents/{{docId}}", tests=expect(404), token="archivistToken"),
            req("Viewer can read a Nova folder", "GET", "/documents/{{docId}}", tests=save(), token="viewerToken"),
        ]),
        folder("4 · Pieces", "missing → received (bureau d'ordre) → filed (scan the box) → withdrawn (with discharge).", [
            req("Receive: acte de naissance", "POST", "/documents/{{docId}}/pieces/{{pieceActeId}}/receive", {"heldAtNodeId": "{{bureauId}}"}, save()),
            req("Receive: bulletin", "POST", "/documents/{{docId}}/pieces/{{pieceBulletinId}}/receive", {"heldAtNodeId": "{{bureauId}}", "note": "Apporté par le père"}, save()),
            req("Receive: diplôme", "POST", "/documents/{{docId}}/pieces/{{pieceDiplomeId}}/receive", {"heldAtNodeId": "{{bureauId}}"}, save()),
            req("Pieces waiting at the bureau d'ordre", "GET", "/pieces/pending", tests=save()),
            req("Scan box B03 (folders + pending pieces)", "GET", "/scan/{{boxB03Qr}}", tests=save()),
            req("✗ File a piece after scanning the wrong box", "POST", "/documents/{{docId}}/pieces/{{pieceActeId}}/file", {"scannedQr": "{{boxB04Qr}}"}, expect(400)),
            req("File: acte de naissance", "POST", "/documents/{{docId}}/pieces/{{pieceActeId}}/file", {"scannedQr": "{{boxB03Qr}}"}, save()),
            req("File: bulletin (folder becomes complete)", "POST", "/documents/{{docId}}/pieces/{{pieceBulletinId}}/file", {"scannedQr": "{{boxB03Qr}}"},
                save() + ['pm.test("folder complete", () => pm.expect(r.folderComplete).to.be.true);']),
            req("File: diplôme", "POST", "/documents/{{docId}}/pieces/{{pieceDiplomeId}}/file", {"scannedQr": "{{boxB03Qr}}"}, save()),
            req("Withdraw: diplôme handed to the student", "POST", "/documents/{{docId}}/pieces/{{pieceDiplomeId}}/withdraw",
                {"toName": "Salma Bennani", "toRelation": "student", "dischargeLabel": "Décharge de retrait du diplôme"}, save()),
            req("Add an extra piece", "POST", "/documents/{{docId}}/pieces", {"label": "Certificat médical"}, save()),
        ]),
        folder("5 · Requests", "Copy, on-site consultation, loan, transfer, reject.", [
            req("Copy: create", "POST", "/requests", {"type": "copy", "documentId": "{{docId}}", "reason": "Demande des parents"}, save(("copyId", "r.id"))),
            req("Copy: approve", "POST", "/requests/{{copyId}}/approve", tests=save()),
            req("Copy: deliver (closed)", "POST", "/requests/{{copyId}}/deliver", tests=save()),
            req("Loan: create (due in 7 days)", "POST", "/requests", {"type": "loan", "documentId": "{{doc2Id}}", "dueAt": "{{loanDue}}", "reason": "Audit"},
                save(("loanId", "r.id")), pre=due),
            req("✗ Second use of a folder already requested", "POST", "/requests", {"type": "original", "documentId": "{{doc2Id}}", "visitorName": "X"}, expect(400)),
            req("Loan: approve", "POST", "/requests/{{loanId}}/approve", tests=save()),
            req("Loan: deliver (folder on loan)", "POST", "/requests/{{loanId}}/deliver", tests=save()),
            req("✗ Move a lent folder", "POST", "/documents/{{doc2Id}}/move", {"toNodeId": "{{boxB04Id}}"}, expect(400),
                desc="The folder is with the borrower: it cannot change box until it comes back."),
            req("✗ Report an incident on a lent folder", "POST", "/incidents",
                {"type": "lost", "documentId": "{{doc2Id}}", "description": "Introuvable"}, expect(400)),
            req("Loans overdue", "GET", "/requests?overdue=true", tests=save()),
            req("Loan: return", "POST", "/requests/{{loanId}}/return", tests=save()),
            req("Consultation: create", "POST", "/requests",
                {"type": "original", "documentId": "{{docId}}", "visitorName": "Karim Bennani", "visitorOrganisation": "Tuteur"}, save(("consultId", "r.id"))),
            req("Consultation: approve", "POST", "/requests/{{consultId}}/approve", tests=save()),
            req("Consultation: start", "POST", "/requests/{{consultId}}/deliver", tests=save()),
            req("Consultation: end", "POST", "/requests/{{consultId}}/return", tests=save()),
            req("Transfer to box B04: create", "POST", "/requests", {"type": "transfer", "documentId": "{{doc2Id}}", "targetNodeId": "{{boxB04Id}}"}, save(("transferId", "r.id"))),
            req("Transfer: approve", "POST", "/requests/{{transferId}}/approve", tests=save()),
            req("Transfer: deliver (folder moved)", "POST", "/requests/{{transferId}}/deliver", tests=save()),
            req("Viewer asks for a copy", "POST", "/requests", {"type": "copy", "documentId": "{{docId}}"}, save(("rejectId", "r.id")), token="viewerToken"),
            req("Reject it", "POST", "/requests/{{rejectId}}/reject", {"reason": "Pas de mandat"}, save()),
            req("List requests", "GET", "/requests", tests=save()),
            req("Request detail", "GET", "/requests/{{copyId}}", tests=save()),
        ]),
        folder("6 · Destruction", "Legal hold, propose a batch, exclude, double approval, execute with PV.", [
            req("Freeze GX-F-2 (contrôle fiscal)", "POST", "/documents/{{gxDoc2Id}}/legal-hold", {"hold": True, "reason": "Contrôle fiscal 2026"}, save()),
            req("Propose a batch for GX (archivist)", "POST", "/destruction-batches", {"organisationId": "{{gxId}}", "note": "Factures échues"},
                save(("batchId", "r.id")), token="archivistToken"),
            req("Batch detail", "GET", "/destruction-batches/{{batchId}}",
                tests=save(("batchItemF3Id", 'r.items.find(i => i.cote === "GX-F-3").itemId'))),
            req("Exclude GX-F-3 (client keeps it)", "POST", "/destruction-batches/{{batchId}}/items/{{batchItemF3Id}}/exclude",
                {"reason": "Le client veut la garder"}, save(), token="archivistToken"),
            req("✗ Execute before approvals", "POST", "/destruction-batches/{{batchId}}/execute", {"pvNumber": "PV-2026-001", "method": "broyage"}, expect(400)),
            req("✗ Archivist cannot approve", "POST", "/destruction-batches/{{batchId}}/approve", tests=expect(403), token="archivistToken"),
            req("Approve (firm admin)", "POST", "/destruction-batches/{{batchId}}/approve", tests=save()),
            req("Client approval", "POST", "/destruction-batches/{{batchId}}/client-approval", {"approverName": "M. Chraibi, DAF de GX"}, save()),
            req("✗ Approve the client step twice", "POST", "/destruction-batches/{{batchId}}/client-approval", {"approverName": "M. Chraibi"}, expect(400)),
            req("Late loan of GX-F-1: create", "POST", "/requests", {"type": "loan", "documentId": "{{gxDoc1Id}}", "dueAt": "{{loanDue}}"},
                save(("lateLoanId", "r.id")), pre=due),
            req("Late loan: approve", "POST", "/requests/{{lateLoanId}}/approve", tests=save()),
            req("Late loan: deliver (GX-F-1 leaves)", "POST", "/requests/{{lateLoanId}}/deliver", tests=save()),
            req("✗ Execute while a folder is on loan", "POST", "/destruction-batches/{{batchId}}/execute",
                {"pvNumber": "PV-2026-001", "method": "broyage"}, expect(400),
                desc="Every folder of the batch must be in its box at execution."),
            req("Late loan: return", "POST", "/requests/{{lateLoanId}}/return", tests=save()),
            req("Execute with procès-verbal", "POST", "/destruction-batches/{{batchId}}/execute",
                {"pvNumber": "PV-2026-001", "method": "broyage", "provider": "DestruPro"}, save()),
            req("List batches", "GET", "/destruction-batches", tests=save()),
            req("✗ Move a destroyed folder", "POST", "/documents/{{gxDoc1Id}}/move", {"toNodeId": "{{boxG01Id}}"}, expect(400)),
            req("✗ Add a piece to a destroyed folder", "POST", "/documents/{{gxDoc1Id}}/pieces", {"label": "Avoir"}, expect(400)),
            req("✗ Report an incident on a destroyed folder", "POST", "/incidents",
                {"type": "lost", "documentId": "{{gxDoc1Id}}", "description": "x"}, expect(400)),
            req("Type: Registre (kept forever)", "POST", "/document-types",
                {"name": "Registre", "retention": {"keepYears": 1, "finalAction": "keep_forever"}}, save(("typeRegistreId", "r.id"))),
            req("Register NV-REG-1 from 2001 (no end of retention)", "POST", "/documents",
                {"organisationId": "{{novaId}}", "nodeId": "{{boxB04Id}}", "documentTypeId": "{{typeRegistreId}}", "cote": "NV-REG-1", "documentDate": "2001-01-01"},
                save(("registerDocId", "r.id")) + ['pm.test("no retention end", () => pm.expect(r.retentionUntil).to.be.null);']),
            req("✗ Nothing to destroy for Nova", "POST", "/destruction-batches", {"organisationId": "{{novaId}}"}, expect(400),
                desc="The 2001 register is kept forever: it is never proposed."),
            req("Edit type Registre (field, piece, 5 years)", "PATCH", "/document-types/{{typeRegistreId}}", {
                "name": "Registre des inscriptions",
                "fields": [{"key": "annee", "label": "Année", "dataType": "number"}],
                "requiredPieces": [{"label": "Registre original"}],
                "retention": {"keepYears": 5, "finalAction": "destroy"},
            }, save(("registreFieldId", "r.fields[0].id"), ("registrePieceId", "r.requiredPieces[0].id")),
                desc="Items with an id are updated, items without one are added, existing items left out are removed."),
            req("Register folder updated by the edit", "GET", "/documents/{{registerDocId}}", tests=save() + [
                'pm.test("new piece missing, retention 2006", () => { pm.expect(r.pieces.some(p => p.label === "Registre original" && p.status === "missing")).to.be.true; pm.expect(r.retentionUntil.slice(0, 4)).to.eql("2006"); });']),
            req("✗ Change the key of an existing field", "PATCH", "/document-types/{{typeRegistreId}}", {
                "name": "Registre des inscriptions",
                "fields": [{"id": "{{registreFieldId}}", "key": "an", "label": "Année", "dataType": "number"}],
                "requiredPieces": [{"id": "{{registrePieceId}}", "label": "Registre original"}],
                "retention": {"keepYears": 5, "finalAction": "destroy"},
            }, expect(400)),
            req("✗ Remove a piece already tracked in a folder", "PATCH", "/document-types/{{typeRegistreId}}", {
                "name": "Registre des inscriptions",
                "fields": [{"id": "{{registreFieldId}}", "key": "annee", "label": "Année", "dataType": "number"}],
                "requiredPieces": [],
                "retention": {"keepYears": 5, "finalAction": "destroy"},
            }, expect(400)),
            req("Back to kept forever, piece optional", "PATCH", "/document-types/{{typeRegistreId}}", {
                "name": "Registre des inscriptions",
                "fields": [{"id": "{{registreFieldId}}", "key": "annee", "label": "Année scolaire", "dataType": "number"}],
                "requiredPieces": [{"id": "{{registrePieceId}}", "label": "Registre original", "mandatory": False}],
                "retention": {"keepYears": 1, "finalAction": "keep_forever"},
            }, save()),
        ]),
        folder("7 · Récolement and incidents", "Box and shelf checks; incidents opened and resolved.", [
            req("✗ Archivist (GX only) checks a Nova box", "POST", "/inventory/box-check",
                {"campaign": "Contrôle GX", "boxQr": "{{boxB03Qr}}", "foundCotes": []}, expect(404), token="archivistToken"),
            req("Archivist checks shelf E05 (only GX boxes count)", "POST", "/inventory/shelf-check",
                {"campaign": "Contrôle GX", "shelfId": "{{shelfE05Id}}", "scannedBoxQrs": ["{{boxB03Qr}}", "{{boxG01Qr}}"]},
                save() + ['pm.test("G01 found, Nova boxes out of scope", () => { pm.expect(r.totals.found).to.eql(1); pm.expect(r.totals.missing).to.eql(0); pm.expect(r.outOfScope).to.eql(1); });'],
                token="archivistToken"),
            req("Box check B03 (INS-152 missing, one misplaced, one unknown)", "POST", "/inventory/box-check",
                {"campaign": "Récolement 2026", "boxQr": "{{boxB03Qr}}", "foundCotes": ["INS-999", "GX-F-3"]}, save()),
            req("Box check B03 again (INS-152 found)", "POST", "/inventory/box-check",
                {"campaign": "Récolement 2026", "boxQr": "{{boxB03Qr}}", "foundCotes": ["INS-152"]}, save()),
            req("Shelf check E05 (B04 not seen)", "POST", "/inventory/shelf-check",
                {"campaign": "Récolement 2026", "shelfId": "{{shelfE05Id}}", "scannedBoxQrs": ["{{boxB03Qr}}", "{{boxG01Qr}}", "QR-INCONNU"]}, save()),
            req("Open incidents", "GET", "/incidents?status=open", tests=save(("incidentId", "r[0].id"))),
            req("Incident detail", "GET", "/incidents/{{incidentId}}", tests=save()),
            req("✗ Archivist cannot see the Nova incident", "GET", "/incidents/{{incidentId}}", tests=expect(404), token="archivistToken"),
            req("Notify the client", "POST", "/incidents/{{incidentId}}/notify-client", tests=save()),
            req("Start investigation", "POST", "/incidents/{{incidentId}}/investigate", tests=save()),
            req("✗ Start the investigation twice", "POST", "/incidents/{{incidentId}}/investigate", tests=expect(400)),
            req("Resolve: box found", "POST", "/incidents/{{incidentId}}/resolve", {"resolution": "Retrouvée sur l'étagère E07", "restored": True}, save()),
            req("Report water damage on INS-153", "POST", "/incidents",
                {"type": "damaged_water", "documentId": "{{doc2Id}}", "description": "Fuite d'eau au plafond"}, save(("incident2Id", "r.id"))),
            req("✗ Second incident on the same folder", "POST", "/incidents",
                {"type": "lost", "documentId": "{{doc2Id}}", "description": "Encore"}, expect(400),
                desc="One open incident at a time per box or folder."),
            req("Resolve: restored", "POST", "/incidents/{{incident2Id}}/resolve", {"resolution": "Restauré par le prestataire", "restored": True}, save()),
            req("Récolement report", "GET", "/inventory/report?campaign=Récolement 2026", tests=save()),
        ]),
        folder("8 · Moves, restitution, history", "Move a box (folders follow), give back all archives of an organisation.", [
            req("✗ Archivist moves a Nova box", "POST", "/nodes/{{boxB04Id}}/move", {"toParentId": "{{shelfE06Id}}"}, expect(404), token="archivistToken"),
            req("✗ Archivist moves a shared shelf", "POST", "/nodes/{{shelfE05Id}}/move", {"toParentId": "{{bureauId}}"}, expect(403), token="archivistToken",
                desc="A shelf can hold boxes of several organisations: only an admin moves it."),
            req("✗ Archivist reads the history of a Nova box", "GET", "/nodes/{{boxB03Id}}/history", tests=expect(404), token="archivistToken"),
            req("Move box B03 to shelf E06", "POST", "/nodes/{{boxB03Id}}/move", {"toParentId": "{{shelfE06Id}}"}, save()),
            req("✗ Move a shelf inside its own box", "POST", "/nodes/{{shelfE05Id}}/move", {"toParentId": "{{boxG01Id}}"}, expect(400)),
            req("Folder card: location followed the box", "GET", "/documents/{{docId}}", tests=save()),
            req("Move a folder to another box", "POST", "/documents/{{doc2Id}}/move", {"toNodeId": "{{boxB03Id}}"}, save()),
            req("Restitution of GX: create", "POST", "/requests/restitution", {"organisationId": "{{gxId}}", "reason": "Changement de cabinet"}, save(("restitutionId", "r.id"))),
            req("✗ A second restitution for GX", "POST", "/requests/restitution", {"organisationId": "{{gxId}}"}, expect(400)),
            req("✗ New GX box while its restitution is open", "POST", "/nodes",
                {"parentId": "{{roomId}}", "levelTypeId": "{{boxLevelId}}", "organisationId": "{{gxId}}", "cote": "S1-G02"}, expect(400)),
            req("Restitution: approve", "POST", "/requests/{{restitutionId}}/approve", tests=save()),
            req("✗ Approve it twice", "POST", "/requests/{{restitutionId}}/approve", tests=expect(400)),
            req("Restitution: hand over (GX leaves)", "POST", "/requests/{{restitutionId}}/deliver", tests=save()),
            req("Destroyed GX-F-1 stays destroyed", "GET", "/documents/{{gxDoc1Id}}",
                tests=save() + ['pm.test("still destroyed", () => pm.expect(r.status).to.eql("destroyed"));']),
            req("✗ New GX folder after GX left", "POST", "/documents", {
                "organisationId": "{{gxId}}", "nodeId": "{{boxG01Id}}", "documentTypeId": "{{typeFactureId}}",
                "cote": "GX-F-9", "metadata": {"montant": 1}}, expect(400)),
            req("Restitution detail (items)", "GET", "/requests/{{restitutionId}}", tests=save()),
            req("History of box B03", "GET", "/nodes/{{boxB03Id}}/history", tests=save()),
            req("Revoke viewer access to Nova", "DELETE", "/access/{{viewerId}}/{{novaId}}", tests=save()),
        ]),
    ],
}

out = pathlib.Path(__file__).resolve().parent.parent / "postman" / "Archive-API.postman_collection.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(collection, indent=2, ensure_ascii=False), encoding="utf-8")
n = sum(len(f["item"]) for f in collection["item"])
print(f"{out} — {len(collection['item'])} folders, {n} requests")
