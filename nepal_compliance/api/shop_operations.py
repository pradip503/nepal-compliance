import json

import frappe
from frappe import _
from frappe.utils import flt, nowdate


def _parse_payload(payload):
	if isinstance(payload, str):
		return json.loads(payload)
	return payload or {}


def _require_permission(doctype, ptype="create"):
	if not frappe.has_permission(doctype, ptype=ptype):
		frappe.throw(_("You do not have permission to {0} {1}.").format(ptype, doctype))


def _get_default_company():
	company = frappe.defaults.get_user_default("Company") or frappe.db.get_single_value(
		"Global Defaults", "default_company"
	)
	if not company:
		companies = frappe.get_all("Company", pluck="name", order_by="creation asc", limit=1)
		company = companies[0] if companies else None
	if not company:
		frappe.throw(_("Please create a Company before using Shop Operations."))
	return company


def _get_default_warehouse(company=None):
	company = company or _get_default_company()
	warehouse = frappe.defaults.get_user_default("Warehouse")
	if warehouse:
		return warehouse

	return frappe.db.get_value(
		"Warehouse",
		{"company": company, "is_group": 0, "disabled": 0},
		"name",
		order_by="creation asc",
	)


def _get_price_list(selling=True):
	fieldname = "selling_price_list" if selling else "buying_price_list"
	default_price_list = frappe.db.get_single_value(
		"Selling Settings" if selling else "Buying Settings", fieldname
	)
	if default_price_list:
		return default_price_list

	return frappe.db.get_value(
		"Price List",
		{"selling": 1 if selling else 0, "buying": 0 if selling else 1, "enabled": 1},
		"name",
		order_by="creation asc",
	)


def _require_value(payload, fieldname, label=None):
	value = payload.get(fieldname)
	if value in (None, ""):
		frappe.throw(_("{0} is required.").format(label or fieldname.replace("_", " ").title()))
	return value


def _validate_stock_item(item_code):
	item = frappe.get_doc("Item", item_code)
	if not item.is_stock_item:
		frappe.throw(_("{0} is not a stock item.").format(item_code))
	return item


def _append_invoice_item(doc, item_code, qty, rate, warehouse):
	doc.append(
		"items",
		{
			"item_code": item_code,
			"qty": flt(qty),
			"rate": flt(rate),
			"warehouse": warehouse,
		},
	)


def _submit_doc(doc):
	doc.insert()
	doc.submit()
	return {
		"name": doc.name,
		"doctype": doc.doctype,
		"route": f"/app/{frappe.scrub(doc.doctype).replace('_', '-')}/{doc.name}",
	}


@frappe.whitelist()
def get_shop_defaults():
	company = _get_default_company()
	return {
		"company": company,
		"warehouse": _get_default_warehouse(company),
		"selling_price_list": _get_price_list(selling=True),
		"buying_price_list": _get_price_list(selling=False),
		"posting_date": nowdate(),
	}


@frappe.whitelist()
def search_items(query=""):
	query = (query or "").strip()
	filters = {"disabled": 0, "is_stock_item": 1}
	or_filters = None
	if query:
		or_filters = {
			"item_code": ["like", f"%{query}%"],
			"item_name": ["like", f"%{query}%"],
		}

	return frappe.get_all(
		"Item",
		filters=filters,
		or_filters=or_filters,
		fields=["item_code", "item_name", "stock_uom"],
		order_by="modified desc",
		limit_page_length=20,
	)


@frappe.whitelist()
def search_customers(query=""):
	return _search_party("Customer", query)


@frappe.whitelist()
def search_suppliers(query=""):
	return _search_party("Supplier", query)


def _search_party(doctype, query=""):
	query = (query or "").strip()
	filters = {"disabled": 0}
	or_filters = None
	if query:
		or_filters = {
			"name": ["like", f"%{query}%"],
			f"{doctype.lower()}_name": ["like", f"%{query}%"],
		}

	return frappe.get_all(
		doctype,
		filters=filters,
		or_filters=or_filters,
		fields=["name", f"{doctype.lower()}_name"],
		order_by="modified desc",
		limit_page_length=20,
	)


@frappe.whitelist()
def search_warehouses(query=""):
	query = (query or "").strip()
	company = _get_default_company()
	filters = {"company": company, "is_group": 0, "disabled": 0}
	or_filters = None
	if query:
		or_filters = {"name": ["like", f"%{query}%"], "warehouse_name": ["like", f"%{query}%"]}

	return frappe.get_all(
		"Warehouse",
		filters=filters,
		or_filters=or_filters,
		fields=["name", "warehouse_name"],
		order_by="modified desc",
		limit_page_length=20,
	)


@frappe.whitelist()
def sell_to_customer(payload):
	payload = _parse_payload(payload)
	_require_permission("Sales Invoice")

	company = payload.get("company") or _get_default_company()
	customer = _require_value(payload, "customer", _("Customer"))
	item_code = _require_value(payload, "item_code", _("Item"))
	warehouse = payload.get("warehouse") or _get_default_warehouse(company)
	qty = flt(_require_value(payload, "qty", _("Quantity")))
	rate = flt(_require_value(payload, "rate", _("Rate")))

	if qty <= 0 or rate < 0:
		frappe.throw(_("Quantity must be positive and rate cannot be negative."))

	_validate_stock_item(item_code)

	doc = frappe.new_doc("Sales Invoice")
	doc.company = company
	doc.customer = customer
	doc.posting_date = payload.get("posting_date") or nowdate()
	doc.update_stock = 1
	doc.set_warehouse = warehouse
	doc.selling_price_list = payload.get("price_list") or _get_price_list(selling=True)
	_append_invoice_item(doc, item_code, qty, rate, warehouse)

	return _submit_doc(doc)


@frappe.whitelist()
def receive_purchase(payload):
	payload = _parse_payload(payload)
	_require_permission("Purchase Invoice")

	company = payload.get("company") or _get_default_company()
	supplier = _require_value(payload, "supplier", _("Supplier"))
	bill_no = _require_value(payload, "bill_no", _("Supplier Invoice No"))
	item_code = _require_value(payload, "item_code", _("Item"))
	warehouse = payload.get("warehouse") or _get_default_warehouse(company)
	qty = flt(_require_value(payload, "qty", _("Quantity")))
	rate = flt(_require_value(payload, "rate", _("Rate")))

	if qty <= 0 or rate < 0:
		frappe.throw(_("Quantity must be positive and rate cannot be negative."))

	_validate_stock_item(item_code)

	doc = frappe.new_doc("Purchase Invoice")
	doc.company = company
	doc.supplier = supplier
	doc.bill_no = bill_no
	doc.bill_date = payload.get("bill_date") or nowdate()
	doc.posting_date = payload.get("posting_date") or nowdate()
	doc.update_stock = 1
	doc.set_warehouse = warehouse
	doc.buying_price_list = payload.get("price_list") or _get_price_list(selling=False)
	_append_invoice_item(doc, item_code, qty, rate, warehouse)

	return _submit_doc(doc)


@frappe.whitelist()
def transfer_stock(payload):
	payload = _parse_payload(payload)
	_require_permission("Stock Entry")

	company = payload.get("company") or _get_default_company()
	item_code = _require_value(payload, "item_code", _("Item"))
	source_warehouse = _require_value(payload, "source_warehouse", _("Source Warehouse"))
	target_warehouse = _require_value(payload, "target_warehouse", _("Target Warehouse"))
	qty = flt(_require_value(payload, "qty", _("Quantity")))

	if qty <= 0:
		frappe.throw(_("Quantity must be positive."))
	if source_warehouse == target_warehouse:
		frappe.throw(_("Source and target warehouses must be different."))

	_validate_stock_item(item_code)

	doc = frappe.new_doc("Stock Entry")
	doc.company = company
	doc.stock_entry_type = "Material Transfer"
	doc.purpose = "Material Transfer"
	doc.posting_date = payload.get("posting_date") or nowdate()
	doc.append(
		"items",
		{
			"item_code": item_code,
			"qty": qty,
			"s_warehouse": source_warehouse,
			"t_warehouse": target_warehouse,
		},
	)

	return _submit_doc(doc)
