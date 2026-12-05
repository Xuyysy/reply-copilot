"""Browser-only preflight for the exact local Safari fixture; not live injection evidence."""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from product_fixture import ProductEvidence, CASES


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--bundle',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    script=args.bundle.read_text(encoding='utf-8')
    evidence=ProductEvidence('1'*32)
    origin='http://127.0.0.1:18765'
    failures=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
        try:
            for case in CASES:
                context=browser.new_context(viewport={'width':402,'height':874},is_mobile=True,has_touch=True,service_workers='block')
                page=context.new_page()
                requests=[]
                errors=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                page_url=origin+evidence.path('rh-product',case)
                report_url=origin+evidence.path('rh-product-report',case)
                def route_request(route):
                    req=route.request
                    if req.url==page_url and req.method=='GET':
                        route.fulfill(status=200,content_type='text/html; charset=utf-8',body=evidence.page(case))
                    elif req.url==report_url and req.method=='POST':
                        ok=evidence.submit(case,json.loads(req.post_data or '{}'))
                        route.fulfill(status=200 if ok else 422,body='accepted' if ok else 'rejected')
                    else:
                        requests.append(req.url)
                        route.abort()
                context.route('**/*',route_request)
                try:
                    page.goto(page_url)
                    page.add_script_tag(content=script)
                    page.locator('button[data-testid="reply"]').click()
                    page.wait_for_function("document.querySelector('#result').textContent !== 'Waiting for native Reply'",timeout=8000)
                    report=evidence.snapshot()['reports'].get(case,{})
                    if not report.get('ok') or requests or errors:
                        raise AssertionError(f'{report!r}; blocked requests={requests!r}; errors={errors!r}')
                    print(f'FIXTURE_BROWSER_PASS {case}',flush=True)
                except Exception as exc:
                    failures.append({'case':case,'error':str(exc)})
                    print(f'FIXTURE_BROWSER_FAIL {case}: {exc}',flush=True)
                finally:
                    context.close()
        finally:
            browser.close()
            args.out.write_text(json.dumps({'mode':'synthetic-chromium-not-safari','evidence':evidence.snapshot(),'failures':failures},indent=2)+'\n')
    if failures:raise SystemExit(1)


if __name__=='__main__':main()
