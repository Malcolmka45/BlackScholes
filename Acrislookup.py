"""
ACRIS Lead Lookup Tool - Raspberry Pi Edition
Kareem Malcolm | NYRE - Charles Rutenberg Realty
Run:
    streamlit run Acrislookup.py
"""
import streamlit as st
import requests
import re
import csv
import io
from datetime import datetime
LEGALS_URL = "https://data.cityofnewyork.us/resource/8h5j-fqxa.json"
MASTER_URL = "https://data.cityofnewyork.us/resource/bnx9-e6tj.json"
PARTIES_URL = "https://data.cityofnewyork.us/resource/636b-3b5g.json"
BOROUGH_MAP = {
    "Manhattan": 1,
    "Bronx": 2,
    "Brooklyn": 3,
    "Queens": 4,
    "Staten Island": 5,
}
def soql_escape(value: str) -> str:
    return (value or "").replace("'", "''")
def normalize_street_name(name: str) -> str:
    if not name:
        return ""
    name = name.upper().strip()
    name = re.sub(r"\.", "", name)
    name = re.sub(r"\s+", " ", name).strip()
    return name
def parse_address(full_address: str):
    if not full_address:
        return None, ""
    full_address = full_address.upper().strip()
    # Remove apt/unit/floor/suite
    full_address = re.sub(
        r"\s+(APT|UNIT|#|STE|SUITE|FL|FLOOR)\s*\S+",
        "",
        full_address,
        flags=re.I,
    )
    # Remove anything after comma
    full_address = full_address.split(",")[0].strip()
    parts = full_address.split(" ", 1)
    if len(parts) == 2 and re.match(r"^[\d-]+$", parts[0]):
        return parts[0], normalize_street_name(parts[1])
    return None, normalize_street_name(full_address)
def expand_suffix(name: str) -> str:
    """
    Expand only ending street suffixes.
    Avoid replacing ST inside SAINT, WEST, etc.
    """
    if not name:
        return ""
    suffix_map = {
        " ST": " STREET",
        " AVE": " AVENUE",
        " RD": " ROAD",
        " DR": " DRIVE",
        " PL": " PLACE",
        " CT": " COURT",
        " PKWY": " PARKWAY",
        " BLVD": " BOULEVARD",
        " LN": " LANE",
        " TER": " TERRACE",
        " CIR": " CIRCLE",
    }
    for short, long_name in suffix_map.items():
        if name.endswith(short):
            return name[: -len(short)] + long_name
    return name
def build_variants(street_name: str):
    variants = []
    def add_variant(value: str):
        value = normalize_street_name(value)
        if value and value not in variants:
            variants.append(value)
    add_variant(street_name)
    add_variant(expand_suffix(street_name))
    if street_name.startswith(("E ", "W ", "N ", "S ")):
        no_dir = " ".join(street_name.split()[1:])
        add_variant(no_dir)
        add_variant(expand_suffix(no_dir))
    return variants
def acris_get(url, params):
    try:
        r = requests.get(url, params=params, timeout=20)
        r.raise_for_status()
        return r.json()
    except requests.exceptions.HTTPError as e:
        body = e.response.text[:600] if e.response is not None else ""
        st.error(
            f"ACRIS API {e.response.status_code if e.response else '??'}: {body or str(e)}"
        )
        return []
    except Exception as e:
        st.error(f"Request failed: {e}")
        return []
def lookup_property(full_address: str, borough: str):
    street_num, street_name = parse_address(full_address)
    if borough not in BOROUGH_MAP:
        st.error(f"Invalid borough: {borough}")
        return []
    borough_code = BOROUGH_MAP[borough]
    if not street_name:
        st.warning("Could not parse street name.")
        return []
    variants = build_variants(street_name)
    with st.expander("Debug: parsed address", expanded=False):
        st.write("Input:", full_address)
        st.write("Street number:", street_num)
        st.write("Street name:", street_name)
        st.write("Variants:", variants)
    legals = []
    used_variant = None
    used_where = None
    # 1) Best match: number + exact street
    for variant in variants:
        if not street_num:
            continue
        where = (
            f"borough = {borough_code} "
            f"AND street_number = '{soql_escape(street_num)}' "
            f"AND upper(street_name) = '{soql_escape(variant)}'"
        )
        with st.spinner(f"Trying exact: {street_num} {variant}"):
            result = acris_get(
                LEGALS_URL,
                {
                    "$where": where,
                    "$limit": 25,
                    "$order": "document_id DESC",
                },
            )
        if result:
            legals = result
            used_variant = variant
            used_where = where
            break
    # 2) Fallback: number + starts_with(first word)
    if not legals and street_num:
        for variant in variants:
            first_word = soql_escape(variant.split()[0])
            where = (
                f"borough = {borough_code} "
                f"AND street_number = '{soql_escape(street_num)}' "
                f"AND starts_with(upper(street_name), '{first_word}')"
            )
            with st.spinner(f"Trying fallback: {street_num} {first_word}*"):
                result = acris_get(
                    LEGALS_URL,
                    {
                        "$where": where,
                        "$limit": 25,
                        "$order": "document_id DESC",
                    },
                )
            if result:
                legals = result
                used_variant = f"{variant} (starts_with)"
                used_where = where
                break
    # 3) Last resort: street-only exact
    if not legals:
        for variant in variants:
            where = (
                f"borough = {borough_code} "
                f"AND upper(street_name) = '{soql_escape(variant)}'"
            )
            with st.spinner(f"Trying street-only: {variant}"):
                result = acris_get(
                    LEGALS_URL,
                    {
                        "$where": where,
                        "$limit": 25,
                        "$order": "document_id DESC",
                    },
                )
            if result:
                legals = result
                used_variant = f"{variant} (street-only)"
                used_where = where
                break
    if not legals:
        st.warning(f"No ACRIS records found for: {full_address} ({borough})")
        st.info("Try full street suffix, remove apt/unit, and confirm borough.")
        return []
    st.success(f"Found {len(legals)} legal record(s) using: {used_variant}")
    with st.expander("Debug: legals query + sample", expanded=False):
        st.write("WHERE:", used_where)
        st.json(legals[:3])
    document_ids = [r.get("document_id") for r in legals if r.get("document_id")]
    if not document_ids:
        st.warning("Legals matched, but no document IDs were returned.")
        return []
    id_list = ",".join(f"'{soql_escape(d)}'" for d in document_ids)
    parties = acris_get(
        PARTIES_URL,
        {
            "$where": f"document_id IN ({id_list}) AND party_type='2'",
            "$limit": 200,
        },
    )
    master_records = acris_get(
        MASTER_URL,
        {
            "$where": f"document_id IN ({id_list})",
            "$limit": 200,
        },
    )
    master_map = {
        r["document_id"]: r for r in master_records if r.get("document_id")
    }
    with st.expander("Debug: joins", expanded=False):
        st.write("Document IDs:", document_ids[:10])
        st.write("Grantee rows:", len(parties))
        st.write("Master rows:", len(master_records))
        if parties:
            st.json(parties[:3])
        if master_records:
            st.json(master_records[:3])
    rows = []
    seen = set()
    for p in parties:
        doc_id = p.get("document_id", "")
        name = (p.get("name") or "N/A").strip()
        key = (name, doc_id)
        if key in seen:
            continue
        seen.add(key)
        addr = " ".join(
            filter(None, [p.get("address_1", ""), p.get("address_2", "")])
        ).strip()
        city = (p.get("city") or "").strip()
        state = (p.get("state") or "").strip()
        zip_ = (p.get("zip") or "").strip()
        m = master_map.get(doc_id, {})
        doc_type = m.get("document_type", "N/A")
        sale_price = m.get("document_amt", "")
        sale_date = m.get("recorded_datetime", "N/A")
        if sale_date and sale_date != "N/A":
            try:
                sale_date = datetime.fromisoformat(
                    sale_date.split("T")[0]
                ).strftime("%m/%d/%Y")
            except Exception:
                sale_date = "N/A"
        price_fmt = "N/A"
        if sale_price and str(sale_price).strip():
            try:
                price_fmt = f"${int(float(sale_price)):,}"
            except Exception:
                price_fmt = str(sale_price)
        rows.append(
            {
                "Lead Address": full_address,
                "Owner/Grantee": name,
                "Mailing Addr": addr,
                "City": city,
                "State": state,
                "ZIP": zip_,
                "Doc Type": doc_type,
                "Sale Price": price_fmt,
                "Sale Date": sale_date,
                "Document ID": doc_id,
            }
        )
    if not rows:
        st.info("Property matched, but no grantee rows were returned.")
    return rows
def rows_to_csv(all_rows):
    if not all_rows:
        return ""
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=all_rows[0].keys())
    writer.writeheader()
    writer.writerows(all_rows)
    return output.getvalue()
# ── UI ────────────────────────────────────────────────────────────────
st.set_page_config(page_title="ACRIS Lead Lookup", page_icon="🏠", layout="wide")
st.title("🏠 ACRIS Lead Lookup")
st.caption("NYC Property Owner Research · Kareem Malcolm, NYRE")
st.sidebar.header("📋 Lead List")
st.sidebar.markdown("One per line: `Address | Borough` (borough optional → defaults Brooklyn)")
sample = """83-15 116th Street | Queens
3840 Greystone Avenue | Bronx
1171 Grenada Place | Bronx
8818 Avenue A | Brooklyn
1599 Bushwick Avenue | Brooklyn
1538 Saint Marks Avenue | Brooklyn
1130 E 83rd Street | Brooklyn"""
bulk_input = st.sidebar.text_area("Addresses", value=sample, height=240)
run_bulk = st.sidebar.button("🔍 Run All Leads", type="primary")
st.subheader("Single Lookup")
col1, col2, col3 = st.columns([3, 1.4, 0.8])
with col1:
    single_address = st.text_input(
        "Street Address",
        placeholder="e.g. 1538 Saint Marks Avenue",
    )
with col2:
    single_borough = st.selectbox("Borough", list(BOROUGH_MAP.keys()), index=2)
with col3:
    st.markdown("<br>", unsafe_allow_html=True)
    run_single = st.button("Lookup")
if run_single and single_address.strip():
    rows = lookup_property(single_address.strip(), single_borough)
    if rows:
        st.success(f"Found {len(rows)} record{'s' if len(rows) != 1 else ''}")
        st.dataframe(rows, use_container_width=True, hide_index=True)
        st.download_button(
            "⬇️ Download CSV",
            data=rows_to_csv(rows),
            file_name=f"acris_{single_address.strip().replace(' ', '_')[:40]}.csv",
            mime="text/csv",
        )
    else:
        st.info("No results. Check debug expanders above.")
if run_bulk and bulk_input.strip():
    lines = [l.strip() for l in bulk_input.splitlines() if l.strip()]
    all_rows = []
    progress = st.progress(0)
    status = st.empty()
    for i, line in enumerate(lines):
        parts = [p.strip() for p in line.split("|")]
        addr = parts[0]
        boro = parts[1] if len(parts) > 1 else "Brooklyn"
        for b in BOROUGH_MAP:
            if b.lower().startswith(boro.lower()) or str(BOROUGH_MAP[b]) == boro:
                boro = b
                break
        status.text(f"{i + 1}/{len(lines)}: {addr} ({boro})")
        rows = lookup_property(addr, boro)
        all_rows.extend(rows)
        progress.progress((i + 1) / len(lines))
    progress.empty()
    status.empty()
    if all_rows:
        st.success(f"Total: {len(all_rows)} records across {len(lines)} addresses")
        st.dataframe(all_rows, use_container_width=True, hide_index=True)
        st.download_button(
            "⬇️ Download All CSV",
            data=rows_to_csv(all_rows),
            file_name=f"acris_bulk_{datetime.now().strftime('%Y%m%d_%H%M')}.csv",
            mime="text/csv",
        )
    else:
        st.warning("No records found in bulk run.")
st.markdown("---")
st.caption("Data: NYC ACRIS via Open Data • For licensed real estate use")
