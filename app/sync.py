import os
import re
import json
import hashlib
import subprocess
import threading
import traceback
from datetime import datetime
from decimal import Decimal

from app.config import get_settings
from app.db import get_backends, get_setting, set_setting, add_log, save_account, save_transactions, get_db_connection

sync_lock = threading.Lock()
update_lock = threading.Lock()


def is_sync_in_progress() -> bool:
    return sync_lock.locked()


def is_update_in_progress() -> bool:
    return update_lock.locked()


def run_sync_locked() -> bool:
    if not sync_lock.acquire(blocking=False):
        return False
    try:
        return run_sync()
    finally:
        sync_lock.release()


def update_woob_modules_locked() -> bool:
    if not update_lock.acquire(blocking=False):
        return False
    try:
        return update_woob_modules()
    finally:
        update_lock.release()

def clean_label(s):
    return "".join(c for c in s.lower() if c.isalnum())

def labels_are_similar(l1, l2):
    c1, c2 = clean_label(l1), clean_label(l2)
    if not c1 or not c2:
        return False
    return (c1 in c2) or (c2 in c1)

def update_woob_modules():
    """Run woob update to download or update bank modules."""
    try:
        add_log("INFO", "Début de la mise à jour des modules Woob...")
        result = subprocess.run(
            ["woob", "update"],
            input="y\n" * 20,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            check=True,
            timeout=300
        )
        add_log("SUCCESS", "Modules Woob mis à jour avec succès !", result.stdout)
        return True
    except subprocess.CalledProcessError as e:
        error_msg = f"Erreur lors de la mise à jour de Woob (Code {e.returncode})"
        details = f"STDOUT:\n{e.stdout}\n\nSTDERR:\n{e.stderr}"
        add_log("FAILED", error_msg, details)
        return False
    except Exception as e:
        add_log("FAILED", f"Erreur système lors de la mise à jour Woob: {str(e)}", traceback.format_exc())
        return False

def run_sync():
    """Main synchronization logic storing directly into SQLite."""
    from woob.core import Woob
    from woob.capabilities.bank import CapBank
    from woob.exceptions import ActionNeeded, BrowserIncorrectPassword

    sync_id = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    add_log("IN_PROGRESS", f"Démarrage de la synchronisation ({sync_id})")
    
    # 1. Retrieve active bank backends from Database
    db_backends = get_backends(include_secrets=True)
    active_backends = [b for b in db_backends if b["active"]]
    
    if not active_backends:
        add_log("SUCCESS", "Aucun compte bancaire actif configuré. Synchronisation terminée (0 transactions ajoutées).")
        set_setting("last_sync_status", "SUCCESS")
        set_setting("last_sync_time", datetime.now().isoformat())
        return True

    # 2. Initialize Woob
    settings = get_settings()
    workdir = settings.woob_workdir
    datadir = settings.woob_datadir
    
    # Auto-fix backends config permissions to prevent security check failures
    backends_path = os.path.join(workdir, "backends")
    if os.path.exists(backends_path):
        try:
            os.chmod(backends_path, 0o600)
        except Exception as perm_err:
            # Log as warning but proceed
            print(f"Warning: Could not chmod {backends_path}: {str(perm_err)}")
            
    try:
        os.makedirs(workdir, exist_ok=True)
        os.makedirs(datadir, exist_ok=True)
        w = Woob(workdir=workdir, datadir=datadir)
    except Exception as e:
        add_log("FAILED", f"Erreur lors de l'initialisation de Woob : {str(e)}", traceback.format_exc())
        return False

    # 3. Align Woob backend config with our SQLite DB
    try:
        configured_backends = {name: module for name, module, _ in w.backends_config.iter_backends()}
        db_names = {b["name"] for b in active_backends}
        for name, module in configured_backends.items():
            db_backend = next((b for b in active_backends if b["name"] == name), None)
            if db_backend is None or db_backend["module"] != module:
                add_log("INFO", f"Suppression du backend Woob obsolète ou erroné : {name} (module: {module})...")
                w.backends_config.remove_backend(name)
                
        for b in active_backends:
            name = b["name"]
            module = b["module"]
            params = b["config"]
            
            try:
                w.load_or_install_module(module)
            except Exception as mod_err:
                add_log("FAILED", f"Impossible de charger ou installer le module '{module}' : {str(mod_err)}")
                continue
            
            if w.backends_config.backend_exists(name):
                w.backends_config.edit_backend(name, params)
            else:
                w.backends_config.add_backend(name, module, params)
    except Exception as e:
        add_log("FAILED", f"Erreur lors de la configuration des backends Woob : {str(e)}", traceback.format_exc())
        return False

    # 4. Load CapBank backends in Woob
    try:
        w.load_backends(CapBank)
    except Exception as e:
        add_log("FAILED", f"Erreur lors du chargement des modules bancaires : {str(e)}", traceback.format_exc())
        return False

    # 5. Fetch and sync accounts and transactions
    backends_errors = []
    total_accounts_saved = 0
    total_transactions_saved = 0
    
    # Woob account type mapping to our SQLite enum
    acc_type_map = {
        0: "courant",       # TYPE_UNKNOWN
        1: "courant",       # TYPE_CHECKING
        2: "livret",        # TYPE_SAVINGS
        3: "livret",        # TYPE_DEPOSIT
        4: "pret",          # TYPE_LOAN
        5: "investissement", # TYPE_MARKET
        6: "courant",       # TYPE_JOINT
        7: "courant"        # TYPE_CARD
    }
    
    for name, backend in w.backend_instances.items():
        if not isinstance(backend, CapBank):
            continue
            
        add_log("INFO", f"Récupération des données pour le compte : {name}...")
        try:
            accounts_list = list(backend.iter_accounts())
            for account in accounts_list:
                account_label = f"{name} - {account.label}"
                add_log("INFO", f"Lecture du compte : {account_label} ({account.id})")
                
                # Save Account Info
                balance_val = float(account.balance) if isinstance(account.balance, (int, float, Decimal)) else 0.0
                acc_type_code = int(account.type) if hasattr(account, 'type') and account.type is not None else 1
                acc_type = acc_type_map.get(acc_type_code, "courant")
                
                # Refine based on name for LEP/LDD if they are labeled
                label_upper = account.label.upper()
                if "LIVRET A" in label_upper:
                    acc_type = "livret"
                elif "LDD" in label_upper or "DEVELOPPEMENT DURABLE" in label_upper:
                    acc_type = "livret"
                elif "LEP" in label_upper:
                    acc_type = "livret"
                elif "PEA" in label_upper or "PORTFEUILLE" in label_upper or "ORD" in label_upper:
                    acc_type = "investissement"
                elif "PRÊT" in label_upper or "CREDIT" in label_upper:
                    acc_type = "pret"
                
                save_account(account.id, name, account_label, balance_val, acc_type)
                total_accounts_saved += 1
                
                # Load existing pending transaction IDs for this account (to clean up missing ones later)
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute("SELECT id FROM transactions WHERE account_id = ? AND coming = 1", (account.id,))
                existing_pending_ids = {row["id"] for row in cursor.fetchall()}
                conn.close()

                # Load existing transaction details for this account
                conn = get_db_connection()
                cursor = conn.cursor()
                cursor.execute("SELECT id, date, amount, label, coming FROM transactions WHERE account_id = ?", (account.id,))
                existing_txs = []
                for row in cursor.fetchall():
                    d = dict(row)
                    if d.get("coming") is None:
                        d["coming"] = 0
                    existing_txs.append(d)
                existing_ids = {row["id"]: row["coming"] for row in existing_txs}
                conn.close()

                # Pre-index split totals and parent transactions by date for O(1) lookup
                split_totals_by_parent = {}
                for et in existing_txs:
                    if "_split_" in et["id"]:
                        parent_id = et["id"].split("_split_", 1)[0]
                        split_totals_by_parent[parent_id] = split_totals_by_parent.get(parent_id, 0.0) + et["amount"]

                parents_by_date = {}
                for et in existing_txs:
                    if "_split_" not in et["id"]:
                        total_amt = et["amount"] + split_totals_by_parent.get(et["id"], 0.0)
                        parents_by_date.setdefault(et["date"], []).append(
                            (total_amt, et["label"], et["coming"])
                        )
                
                incoming_sig_counts = {}
                seen_pending_ids = set()
                duplicate_count = 0
                
                # Fetch Transactions for this Account
                transactions_to_save = []
                try:
                    for tr in backend.iter_history(account):
                        # Formatting dates
                        tr_date = ""
                        if hasattr(tr, 'date') and tr.date:
                            tr_date = tr.date.strftime("%Y-%m-%d") if hasattr(tr.date, 'strftime') else str(tr.date)
                        
                        tr_rdate = ""
                        if hasattr(tr, 'rdate') and tr.rdate:
                            tr_rdate = tr.rdate.strftime("%Y-%m-%d") if hasattr(tr.rdate, 'strftime') else str(tr.rdate)
                        
                        # Format amount
                        amount_val = float(tr.amount) if isinstance(tr.amount, (int, float, Decimal)) else float(str(tr.amount))
                        
                        # Determine ID: use Woob's native ID if available, otherwise stable signature hash
                        if hasattr(tr, 'id') and tr.id:
                            tr_id = tr.id
                        else:
                            key = (tr_date, tr.label or "", amount_val)
                            count = incoming_sig_counts.get(key, 0)
                            incoming_sig_counts[key] = count + 1
                            hash_input = f"{account.id}_{tr_date}_{amount_val}_{tr.label or ''}_{count}"
                            tr_id = "stable_" + hashlib.md5(hash_input.encode('utf-8')).hexdigest()[:16]
                        
                        # Format coming flag
                        coming_val = 1 if getattr(tr, 'coming', False) else 0
                        if coming_val:
                            seen_pending_ids.add(tr_id)
                        
                        # Check if this transaction or any split part of it is already in the database by ID
                        is_duplicate = False
                        if tr_id in existing_ids:
                            db_coming = existing_ids[tr_id]
                            # If already cleared in DB, it is a duplicate.
                            # If pending in DB and pending incoming, it is a duplicate (no change).
                            # We only update if it is pending in DB but cleared incoming (db_coming == 1 and coming_val == 0).
                            if db_coming == 0 or (db_coming == 1 and coming_val == 1):
                                is_duplicate = True
                        
                        if not is_duplicate and tr_id in split_totals_by_parent:
                            is_duplicate = True
                        
                        # Fallback: check if a transaction with same date, amount (reconstructed if split), and similar label exists
                        if not is_duplicate:
                            for total_amount, et_label, et_coming in parents_by_date.get(tr_date, ()):
                                if abs(total_amount - amount_val) < 0.0001 and labels_are_similar(tr.label or "", et_label):
                                    if et_coming == 0 or (et_coming == 1 and coming_val == 1):
                                        is_duplicate = True
                                        break
                        
                        # Stop fetching history if we hit transactions already in database
                        if is_duplicate:
                            duplicate_count += 1
                            if duplicate_count >= 5: # Break after 5 duplicates to be safe against minor sorting/pending shifts
                                add_log("INFO", f"Synchronisation optimisée : transactions déjà présentes détectées pour {account.id}. Fin de la lecture.")
                                break
                            continue
                        else:
                            duplicate_count = 0

                        # Limit first sync to 12 months history
                        if tr_date:
                            try:
                                t_dt = datetime.strptime(tr_date, "%Y-%m-%d")
                                days_old = (datetime.now() - t_dt).days
                                if days_old > 365:
                                    add_log("INFO", f"Limite d'historique de 12 mois atteinte pour {account.id}. Fin de la lecture.")
                                    break
                            except ValueError:
                                pass
                        
                        # Format coming flag
                        # (Already set early as coming_val)
                        
                        transactions_to_save.append({
                            "id": tr_id,
                            "account_id": account.id,
                            "date": tr_date,
                            "rdate": tr_rdate,
                            "label": tr.label or "",
                            "amount": amount_val,
                            "category": "", # Will be auto-categorized by database helper
                            "type": "",
                            "note": "",
                            "checked": 0,
                            "decalage": 0,
                            "coming": coming_val
                        })
                        
                    if transactions_to_save:
                        saved_count = save_transactions(transactions_to_save)
                        total_transactions_saved += saved_count
                        
                    # Delete obsolete pending transactions that disappeared from the bank feed
                    obsolete_pending_ids = existing_pending_ids - seen_pending_ids
                    if obsolete_pending_ids:
                        conn = get_db_connection()
                        cursor = conn.cursor()
                        for op_id in obsolete_pending_ids:
                            cursor.execute("DELETE FROM transactions WHERE id = ?", (op_id,))
                        conn.commit()
                        conn.close()
                        
                except ActionNeeded as e:
                    auth_err = f"Authentification Forte requise pour {name} (Compte {account.id}) : {str(e)}"
                    backends_errors.append(auth_err)
                    add_log("FAILED", auth_err, f"URL de validation : {getattr(e, 'url', 'N/A')}\n\nDétails : {str(e)}")
                except Exception as e:
                    acc_err = f"Erreur lors de la lecture de l'historique de {account_label} : {str(e)}"
                    if acc_type_code in (3, 4, 5):
                        add_log("INFO", f"Note: Impossible de récupérer l'historique des transactions pour {account_label} ({str(e)}). Le solde a été mis à jour.")
                    else:
                        backends_errors.append(acc_err)
                        failed_url = "N/A"
                        if hasattr(e, 'response') and e.response is not None and hasattr(e.response, 'url'):
                            failed_url = e.response.url
                        elif 'backend' in locals() and hasattr(backend, 'browser') and getattr(backend.browser, 'url', None):
                            failed_url = backend.browser.url
                        add_log("FAILED", acc_err, f"URL tentée : {failed_url}\n\n{traceback.format_exc()}")
                    
        except ActionNeeded as e:
            auth_err = f"Authentification Forte requise pour {name} : {str(e)}"
            backends_errors.append(auth_err)
            add_log("FAILED", auth_err, f"URL de validation : {getattr(e, 'url', 'N/A')}\n\nDétails : {str(e)}")
        except BrowserIncorrectPassword as e:
            pwd_err = f"Identifiants incorrects pour {name} : {str(e)}"
            backends_errors.append(pwd_err)
            add_log("FAILED", pwd_err)
        except Exception as e:
            err_str = str(e)
            is_temp_server_error = any(code in err_str for code in ("503 Server Error", "502 Bad Gateway", "504 Gateway Timeout", "500 Internal Server Error", "Connection timed out", "TimeoutError", "Service Unavailable"))
            
            failed_url = "N/A"
            if hasattr(e, 'response') and e.response is not None and hasattr(e.response, 'url'):
                failed_url = e.response.url
            elif 'backend' in locals() and hasattr(backend, 'browser') and getattr(backend.browser, 'url', None):
                failed_url = backend.browser.url
            
            back_err = f"Erreur lors de l'accès à la banque {name} : {err_str}"
            if is_temp_server_error:
                add_log("INFO", f"Note: La banque {name} est temporairement inaccessible ({err_str}). URL tentée : {failed_url}. Les autres banques ont été lues avec succès.")
            else:
                backends_errors.append(back_err)
                add_log("FAILED", back_err, f"URL tentée : {failed_url}\n\n{traceback.format_exc()}")

    # Log summary
    if backends_errors:
        add_log("FAILED", f"Synchronisation terminée avec des erreurs. {total_accounts_saved} comptes lus, {total_transactions_saved} transactions synchronisées.")
        set_setting("last_sync_status", "PARTIAL_FAILED")
        set_setting("last_sync_time", datetime.now().isoformat())
        return False
    else:
        add_log("SUCCESS", f"Synchronisation réussie ! {total_accounts_saved} comptes lus, {total_transactions_saved} transactions enregistrées dans la base de données locale.")
        set_setting("last_sync_status", "SUCCESS")
        set_setting("last_sync_time", datetime.now().isoformat())
        return True
