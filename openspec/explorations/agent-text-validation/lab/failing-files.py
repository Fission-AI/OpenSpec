"""failing-files.py <suite-A.json> <suite-C.json> <C-dir>: test files that fail in C and pass in A."""
import json, sys
def failed(p):
    return {r["name"].split("/test/", 1)[1] for r in json.load(open(p))["testResults"] if r["status"] == "failed"}
for f in sorted(failed(sys.argv[2]) - failed(sys.argv[1])):
    print("test/" + f)
