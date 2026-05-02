frappe.provide("nepal_compliance.shop_operations");

frappe.pages["shop-operations-simple"].on_page_load = function (wrapper) {
	new nepal_compliance.shop_operations.ShopOperationsPage(wrapper);
};

nepal_compliance.shop_operations.ShopOperationsPage = class ShopOperationsPage {
	constructor(wrapper) {
		this.wrapper = wrapper;
		this.page = frappe.ui.make_app_page({
			parent: wrapper,
			title: __("Shop Operations"),
			single_column: true,
		});
		this.defaults = {};
		this.controls = {};
		this.render();
		this.load_defaults();
	}

	render() {
		this.page.main.html(`
			<div class="shop-operations-page">
				<div class="shop-hero">
					<div>
						<div class="shop-eyebrow">${__("Simple ERPNext")}</div>
						<h2>${__("Shop Operations")}</h2>
						<p>${__("Sell, receive purchases, and move stock without opening the full ERPNext forms.")}</p>
					</div>
					<button class="btn btn-default btn-sm" data-action="refresh-defaults">
						${__("Refresh Defaults")}
					</button>
				</div>

				<div class="shop-grid">
					<div class="shop-card" data-form="sale">
						<div class="shop-card-header">
							<div>
								<h3>${__("Sell to Customer")}</h3>
								<p>${__("Creates a Sales Invoice and deducts stock.")}</p>
							</div>
						</div>
						<div class="shop-form" data-fields="sale"></div>
						<button class="btn btn-primary btn-block" data-action="submit-sale">
							${__("Submit Sale")}
						</button>
					</div>

					<div class="shop-card" data-form="purchase">
						<div class="shop-card-header">
							<div>
								<h3>${__("Receive Purchase")}</h3>
								<p>${__("Creates a Purchase Invoice and adds stock.")}</p>
							</div>
						</div>
						<div class="shop-form" data-fields="purchase"></div>
						<button class="btn btn-primary btn-block" data-action="submit-purchase">
							${__("Submit Purchase")}
						</button>
					</div>

					<div class="shop-card" data-form="transfer">
						<div class="shop-card-header">
							<div>
								<h3>${__("Transfer Stock")}</h3>
								<p>${__("Moves stock from one godam to another.")}</p>
							</div>
						</div>
						<div class="shop-form" data-fields="transfer"></div>
						<button class="btn btn-primary btn-block" data-action="submit-transfer">
							${__("Submit Transfer")}
						</button>
					</div>
				</div>
			</div>
		`);

		this.make_controls();
		this.bind_actions();
	}

	make_controls() {
		this.controls.sale = this.make_form_controls("sale", [
			{ fieldname: "customer", label: __("Customer"), fieldtype: "Link", options: "Customer", reqd: 1 },
			{ fieldname: "item_code", label: __("Product"), fieldtype: "Link", options: "Item", reqd: 1 },
			{ fieldname: "warehouse", label: __("Selling Warehouse"), fieldtype: "Link", options: "Warehouse", reqd: 1 },
			{ fieldname: "qty", label: __("Quantity"), fieldtype: "Float", reqd: 1 },
			{ fieldname: "rate", label: __("Selling Rate"), fieldtype: "Currency", reqd: 1 },
		]);

		this.controls.purchase = this.make_form_controls("purchase", [
			{ fieldname: "supplier", label: __("Supplier"), fieldtype: "Link", options: "Supplier", reqd: 1 },
			{ fieldname: "bill_no", label: __("Supplier Invoice No"), fieldtype: "Data", reqd: 1 },
			{ fieldname: "item_code", label: __("Product"), fieldtype: "Link", options: "Item", reqd: 1 },
			{ fieldname: "warehouse", label: __("Receiving Warehouse"), fieldtype: "Link", options: "Warehouse", reqd: 1 },
			{ fieldname: "qty", label: __("Quantity"), fieldtype: "Float", reqd: 1 },
			{ fieldname: "rate", label: __("Purchase Rate"), fieldtype: "Currency", reqd: 1 },
		]);

		this.controls.transfer = this.make_form_controls("transfer", [
			{ fieldname: "item_code", label: __("Product"), fieldtype: "Link", options: "Item", reqd: 1 },
			{ fieldname: "source_warehouse", label: __("From Godam"), fieldtype: "Link", options: "Warehouse", reqd: 1 },
			{ fieldname: "target_warehouse", label: __("To Godam"), fieldtype: "Link", options: "Warehouse", reqd: 1 },
			{ fieldname: "qty", label: __("Quantity"), fieldtype: "Float", reqd: 1 },
		]);
	}

	make_form_controls(form_name, fields) {
		const controls = {};
		const container = this.page.main.find(`[data-fields="${form_name}"]`);

		fields.forEach((field) => {
			const df = {
				...field,
				only_select: field.fieldtype === "Link",
			};

			if (field.options === "Item") {
				df.get_query = () => ({
					filters: {
						disabled: 0,
						is_stock_item: 1,
					},
				});
			}

			if (field.options === "Warehouse") {
				df.get_query = () => {
					const filters = {
						disabled: 0,
						is_group: 0,
					};
					if (this.defaults.company) {
						filters.company = this.defaults.company;
					}
					return { filters };
				};
			}

			const field_wrapper = $('<div class="shop-field"></div>').appendTo(container);
			const control = frappe.ui.form.make_control({
				parent: field_wrapper,
				df,
				render_input: true,
			});
			controls[field.fieldname] = control;
		});

		return controls;
	}

	bind_actions() {
		this.page.main.find('[data-action="refresh-defaults"]').on("click", () => this.load_defaults());
		this.page.main.find('[data-action="submit-sale"]').on("click", () => {
			this.submit("sale", "nepal_compliance.api.shop_operations.sell_to_customer");
		});
		this.page.main.find('[data-action="submit-purchase"]').on("click", () => {
			this.submit("purchase", "nepal_compliance.api.shop_operations.receive_purchase");
		});
		this.page.main.find('[data-action="submit-transfer"]').on("click", () => {
			this.submit("transfer", "nepal_compliance.api.shop_operations.transfer_stock");
		});
	}

	load_defaults() {
		frappe.call({
			method: "nepal_compliance.api.shop_operations.get_shop_defaults",
			freeze: true,
			freeze_message: __("Loading shop defaults..."),
			callback: (response) => {
				this.defaults = response.message || {};
				this.apply_defaults();
				frappe.show_alert({ message: __("Shop defaults loaded"), indicator: "green" });
			},
		});
	}

	apply_defaults() {
		["sale", "purchase"].forEach((form_name) => {
			if (this.defaults.warehouse && this.controls[form_name]?.warehouse) {
				this.controls[form_name].warehouse.set_value(this.defaults.warehouse);
			}
		});
	}

	get_values(form_name) {
		const values = {};
		const controls = this.controls[form_name] || {};
		for (const [fieldname, control] of Object.entries(controls)) {
			values[fieldname] = control.get_value();
			if (control.df.reqd && !values[fieldname]) {
				frappe.throw(__("{0} is required.", [control.df.label]));
			}
		}
		return values;
	}

	submit(form_name, method) {
		let values;
		try {
			values = this.get_values(form_name);
		} catch (error) {
			return;
		}

		frappe.confirm(__("Submit this transaction?"), () => {
			frappe.call({
				method,
				args: {
					payload: values,
				},
				freeze: true,
				freeze_message: __("Submitting transaction..."),
				callback: (response) => {
					const result = response.message;
					if (!result) return;

					frappe.show_alert({
						message: __("{0} {1} submitted", [result.doctype, result.name]),
						indicator: "green",
					});
					this.clear_form(form_name);
					this.apply_defaults();
					this.show_success_dialog(result);
				},
			});
		});
	}

	clear_form(form_name) {
		const controls = this.controls[form_name] || {};
		Object.values(controls).forEach((control) => control.set_value(""));
	}

	show_success_dialog(result) {
		frappe.msgprint({
			title: __("Transaction Submitted"),
			indicator: "green",
			message: `
				<p>${__("{0} submitted successfully.", [result.doctype])}</p>
				<p><strong>${frappe.utils.escape_html(result.name)}</strong></p>
			`,
			primary_action: {
				label: __("Open Document"),
				action: () => {
					frappe.set_route("Form", result.doctype, result.name);
				},
			},
		});
	}
};
