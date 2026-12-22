"""StockRelay client for Python 3.11+. One immutable client per identity."""
from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field, replace
from typing import Any, Mapping
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

Data = dict[str, Any]


class RelayError(RuntimeError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _segment(value: str) -> str:
    if not re.fullmatch(r'[a-zA-Z0-9_-]+', value):
        raise ValueError('Invalid resource ID')
    return value


@dataclass(frozen=True, slots=True)
class StockRelay:
    base: str
    token: str = field(default='', repr=False)
    timeout: float = 20.0

    def __post_init__(self):
        url = urlsplit(self.base)
        local = url.hostname in {'127.0.0.1', 'localhost', '::1'}
        if (not url.hostname or url.username is not None or url.password is not None
            or url.query or url.fragment or not (
                url.scheme == 'https' or (url.scheme == 'http' and local)
            )):
            raise ValueError('Choose HTTPS or a local loopback endpoint')
        if self.token and not re.fullmatch(r'[0-9a-f]{64}', self.token):
            raise ValueError('Malformed session')

    def _request(self, path: str, body: Data | None = None) -> Data:
        headers = {'Accept': 'application/json', 'Cache-Control': 'no-store'}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        data = None
        if body is not None:
            headers['Content-Type'] = 'application/json'
            data = json.dumps(body, allow_nan=False, separators=(',', ':')).encode()
        request = Request(self.base.rstrip('/') + path, data=data, headers=headers)
        try:
            with build_opener(_NoRedirect()).open(request, timeout=self.timeout) as res:
                return json.load(res)
        except HTTPError as exc:
            with exc:
                try:
                    message = json.load(exc).get('message')
                except (ValueError, AttributeError):
                    message = None
            raise RelayError(exc.code, message or 'Request failed') from None

    def health(self) -> Data:
        return self._request('/health')

    def request_code(self, team: str, phone: str) -> Data:
        return self._request('/auth/code', {'team': team, 'phone': phone})

    def sign_in(self, team: str, phone: str, code: str) -> StockRelay:
        result = self._request('/auth/verify', {'team': team, 'phone': phone, 'code': code})
        if not result.get('token'):
            raise RelayError(401, 'Missing session')
        return replace(self, token=result['token'])

    def sign_out(self) -> None:
        self._request('/auth/logout', {})

    def me(self) -> Data:
        return self._request('/me')

    def work(self) -> Data:
        return self._request('/work')

    def members(self, *, q='', address='', area='', page=1, archive=False) -> Data:
        filters = dict(q=q, address=address, area=area, page=page, archive=int(archive))
        return self._request('/members?' + urlencode(filters))

    def member(self, member_id: str) -> Data:
        return self._request('/members/' + _segment(member_id))

    def dispatch(self, plan: Data) -> Data:
        return self._request('/deliveries', plan)

    def delivery(self, delivery_id: str) -> Data:
        return self._request('/deliveries/' + _segment(delivery_id))

    def revise(self, delivery_id: str, plan: Data) -> Data:
        return self._request('/deliveries/' + _segment(delivery_id), plan)

    def complete(self, delivery_id: str, receipt: Data) -> Data:
        return self._request('/deliveries/' + _segment(delivery_id) + '/complete', receipt)

    def cancel(self, delivery_id: str, change: Data) -> Data:
        return self._request('/deliveries/' + _segment(delivery_id) + '/cancel', change)

    def report(self, day: str | None = None) -> Data:
        return self._request('/report' + ('?' + urlencode({'day': day}) if day else ''))

    def close_follow_up(self, visit_id: str, result: Data) -> Data:
        return self._request('/visits/' + _segment(visit_id) + '/close', result)


def prepare_receipt(detail: Data, *, request_id: str, stock: Mapping[str, int],
                    extras: Mapping[str, float], outcome='', remaining_day=None) -> Data:
    """Prepare once, then reuse the exact body if transport fails."""
    task = detail['task']
    if not task['canComplete']:
        raise PermissionError('The current user cannot complete this delivery')
    if not 12 <= len(request_id) <= 128:
        raise ValueError('Provide a stable request ID')

    def collect(rows, actual, key, integral):
        if set(actual) != {row[key] for row in rows}:
            raise ValueError('Check every line')
        result = []
        for row in rows:
            qty = actual[row[key]]
            if (type(qty) not in (float, int) or not math.isfinite(qty)
                or not 0 <= qty <= row['qty'] or (integral and type(qty) is not int)):
                raise ValueError('Check actual quantity')
            result.append({key: row[key], 'qty': qty})
        return result

    lines = collect(task['lines'], stock, 'sku', True)
    other = collect(task['extras'], extras, 'id', False)
    if not any(item['qty'] > 0 for item in lines + other):
        raise ValueError('Enter a delivered quantity')
    result = dict(requestId=request_id, rev=task['rev'], memberRev=task['member_rev'],
                  configRev=detail['configRev'], lines=lines, extras=other, outcome=outcome)
    if remaining_day:
        result['remainingDay'] = remaining_day
    return result
