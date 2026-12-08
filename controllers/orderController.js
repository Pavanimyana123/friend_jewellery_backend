const fs = require("fs");
const OrderModel = require("../models/orderModel");
const db = require("../db");
const transporter = require('../emailConfig');
const dotenv = require('dotenv');
const axios = require('axios');

dotenv.config();

const getLastOrderNumber = (req, res) => {
    OrderModel.getLastOrderNumber((err, result) => {
        if (err) {
            console.error("Error fetching last order number:", err);
            return res.status(500).json({ error: "Failed to fetch last order number" });
        }

        if (result.length > 0) {
            const ordNumbers = result
                .map(row => row.order_number)
                .filter(order => order.startsWith("ORD"))
                .map(order => parseInt(order.slice(3), 10));

            const lastOrderNumber = Math.max(...ordNumbers);
            const nextOrderNumber = `ORD${String(lastOrderNumber + 1).padStart(3, "0")}`;

            res.json({ lastOrderNumber: nextOrderNumber });
        } else {
            res.json({ lastOrderNumber: "ORD001" });
        }
    });
};

const SMS_CONFIG = {
    username: process.env.SMS_USERNAME || "friendsjewellers",
    password: process.env.SMS_PASSWORD || "user@123",
    senderId: process.env.SMS_SENDERID || "FRNJEW",
    entityId: process.env.SMS_ENTITYID || "1101383680000087435",
    templateIds: {
        cust_reg: process.env.SMS_REGISTRATIONTEMPLATEID || "1107175681528365074",
        app_download: process.env.SMS_APKDOWNLOADTEMPLATEID || "1107176139706909553",
        default: process.env.SMS_OTPTEMPLATEID || "1107175024835612317",
    },
};

// ✅ SMS sending function
async function sendSMS(phoneNumber, message, templateType = "default") {
    try {
        const cleanedNumber = phoneNumber.replace(/\D/g, "");
        if (cleanedNumber.length !== 10) {
            throw new Error("Invalid phone number length");
        }

        const templateId =
            SMS_CONFIG.templateIds[templateType] || SMS_CONFIG.templateIds.default;

        // ✅ Match the exact DLT-approved message format
        let finalMessage = message;
        if (templateType === "app_download") {
            finalMessage =
                "Dear Customer, Please click on the link below to download the APK to know your order details : https://drive.google.com/file/d/1oVzEOoTlWQnQpZB1-iln3NjbwjXw-Ybn/view?usp=drive_link - NEW FRIENDS JEWELLERY";
        } else if (templateType === "cust_reg") {
            finalMessage =
                "Dear Customer, please complete your registration by clicking the link below: https://newfriendsjewellers.com/c-register";
        }

        const smsUrl = `https://www.smsjust.com/blank/sms/user/urlsms.php?username=${SMS_CONFIG.username}&pass=${SMS_CONFIG.password}&senderid=${SMS_CONFIG.senderId}&dest_mobileno=${cleanedNumber}&message=${encodeURIComponent(
            finalMessage
        )}&dltentityid=${SMS_CONFIG.entityId}&dlttempid=${templateId}&response=Y`;

        // console.log("SMS URL=",smsUrl)

        const response = await axios.get(smsUrl);

        // console.log(`✅ SMS sent to ${cleanedNumber}:`, response.data);

        return { success: true, messageId: response.data || null };
    } catch (error) {
        console.error("❌ SMS sending error:", error.message);
        return { success: false, error: error.message };
    }
}

const createOrder = async (req, res) => {
    try {
        if (!req.body.order) {
            return res.status(400).json({ error: "Missing 'order' field in request body" });
        }

        const orders = Array.isArray(req.body.order) ? req.body.order : [req.body.order];

        // Fetch current max actual_order_id
        const rows = await new Promise((resolve, reject) => {
            db.query("SELECT MAX(CAST(actual_order_id AS UNSIGNED)) AS maxId FROM orders", (err, results) => {
                if (err) reject(err);
                else resolve(results);
            });
        });

        const maxId = rows[0]?.maxId || 0;
        let currentActualId = parseInt(maxId, 10) || 0;

        // Flag to know if any new order was inserted
        let isNewOrderInserted = false;
        let firstOrderData = null;

        const queries = orders.map(async (orderStr, index) => {
            const orderData = JSON.parse(orderStr);
            let imageUrl = null;
            let imageFile = req.files?.[index];

            // Handle image (base64 or file upload)
            if (orderData.imagePreview && orderData.imagePreview.startsWith("data:image")) {
                const base64Data = orderData.imagePreview.replace(/^data:image\/\w+;base64,/, "");
                const imageBuffer = Buffer.from(base64Data, "base64");
                const imageName = `uploads/${Date.now()}.png`;
                fs.writeFileSync(imageName, imageBuffer);
                imageUrl = `/${imageName}`;
            } else if (imageFile) {
                imageUrl = `/uploads/${imageFile.filename}`;
            }

            const actual_order_id = orderData.actual_order_id || ++currentActualId;
            const voucher_number = `${orderData.order_number}-${orderData.bill_number}`;

            const values = [
                orderData.account_id || null, orderData.mobile || "", orderData.account_name || "",
                orderData.email || "", orderData.address1 || "", orderData.address2 || "",
                orderData.city || "", orderData.pincode || "", orderData.state || "",
                orderData.state_code || "", orderData.aadhar_card || "", orderData.gst_in || "",
                orderData.pan_card || "", orderData.date || new Date().toISOString().split("T")[0],
                orderData.order_number || "", orderData.bill_number || "",
                orderData.manual_order_number || "",
                voucher_number, orderData.estimated_delivery_date === "" ? null : orderData.estimated_delivery_date ? new Date(orderData.estimated_delivery_date).toISOString().split('T')[0] : null,
                orderData.metal || "", orderData.category || "", orderData.subcategory || "",
                orderData.product_design_name || "", orderData.purity || null, orderData.gross_weight || 0,
                orderData.stone_weight || 0, orderData.stone_price || 0, orderData.weight_bw || 0,
                orderData.wastage_on || "", parseFloat(orderData.wastage_percentage) || 0, orderData.wastage_weight || 0,
                orderData.total_weight_aw || 0, orderData.rate || 0, orderData.amount || 0,
                orderData.mc_on || "", parseFloat(orderData.mc_percentage) || 0, orderData.total_mc || 0,
                orderData.tax_percentage || 0, orderData.tax_amount || 0, orderData.total_price || 0,
                orderData.remarks || "", orderData.delivery_date === "" ? null : orderData.delivery_date ? new Date(orderData.delivery_date).toISOString().split('T')[0] : null,
                imageUrl, orderData.order_status || "", orderData.qty || "", orderData.status || "",
                orderData.assigned_status || "Not Assigned", orderData.stone_name || "", orderData.o_size || "",
                orderData.o_length || "", orderData.overall_total_weight || "", orderData.overall_total_price || "",
                orderData.overall_stone_price || 0, orderData.overall_total_mc || 0, orderData.overall_tax_amt || 0,
                orderData.advance_gross_wt || 0, orderData.fine_wt || 0, orderData.advance_finewt_amt || 0, orderData.advance_amount || 0,
                orderData.balance_amt || 0, orderData.net_wt || 0, orderData.summary_price || 0, orderData.summary_rate || 0, orderData.receipt_amt || 0,
                orderData.item_advance_amt || 0,          // NEW
                orderData.remaining_actual_price || 0,    // NEW
                actual_order_id
            ];

            return new Promise((resolve, reject) => {
                db.query("SELECT 1 FROM orders WHERE actual_order_id = ?", [actual_order_id], (err, result) => {
                    if (err) return reject(err);

                    if (result.length > 0) {
                        // ✅ UPDATE
                        const updateSql = `
              UPDATE orders SET 
                account_id=?, mobile=?, account_name=?, email=?, address1=?, address2=?, city=?, pincode=?, state=?, state_code=?,
                aadhar_card=?, gst_in=?, pan_card=?, date=?, order_number=?, bill_number=?, manual_order_number=?, voucher_number=?, estimated_delivery_date=?, metal=?, category=?,
                subcategory=?, product_design_name=?, purity=?, gross_weight=?, stone_weight=?, stone_price=?, weight_bw=?, wastage_on=?, wastage_percentage=?, wastage_weight=?,
                total_weight_aw=?, rate=?, amount=?, mc_on=?, mc_percentage=?, total_mc=?, tax_percentage=?, tax_amount=?, total_price=?,remarks=?, 
                delivery_date=?, image_url=?, order_status=?, qty=?, status=?, assigned_status=?, stone_name=?, o_size=?, o_length=?, overall_total_weight=?,
                overall_total_price=?, overall_stone_price=?, overall_total_mc=?, overall_tax_amt=?, advance_gross_wt=?, fine_wt=?, advance_finewt_amt=?, advance_amount=?, balance_amt=?, net_wt=?,
                summary_price=?, summary_rate=?, receipt_amt=?, item_advance_amt=?, remaining_actual_price=?
              WHERE actual_order_id=?`;

                        // values already ends with actual_order_id, which is the WHERE parameter.
                        // (Same result as the old splice(63,1) + push, but not tied to a fixed index.)
                        const updateValues = [...values];

                        db.query(updateSql, updateValues, (err, result) => {
                            if (err) reject(err);
                            else resolve(result);
                        });

                    } else {
                        // ✅ INSERT
                        const insertSql = `
              INSERT INTO orders (
                account_id, mobile, account_name, email, address1, address2, city, pincode, state, state_code, 
                aadhar_card, gst_in, pan_card, date, order_number, bill_number, manual_order_number, voucher_number, estimated_delivery_date, metal, category, subcategory, product_design_name, purity, 
                gross_weight, stone_weight, stone_price, weight_bw, wastage_on, wastage_percentage, wastage_weight, 
                total_weight_aw, rate, amount, mc_on, mc_percentage, total_mc, tax_percentage, tax_amount, total_price, 
                remarks, delivery_date, image_url, order_status, qty, status, assigned_status, stone_name, o_size, o_length, 
                overall_total_weight, overall_total_price, overall_stone_price, overall_total_mc, overall_tax_amt, 
                advance_gross_wt, fine_wt, advance_finewt_amt, advance_amount, balance_amt, net_wt, summary_price, 
                summary_rate, receipt_amt, item_advance_amt, remaining_actual_price, actual_order_id
              ) VALUES (${Array(values.length).fill("?").join(", ")})`;

                        db.query(insertSql, values, (err, result) => {
                            if (err) reject(err);
                            else {
                                isNewOrderInserted = true; // ✅ Mark that a new order was added
                                if (!firstOrderData) firstOrderData = orderData; // capture first inserted order
                                resolve(result);
                            }
                        });
                    }
                });
            });
        });

        await Promise.all(queries);

        // ✅ Send SMS only if a new order was inserted
        if (isNewOrderInserted && firstOrderData && firstOrderData.mobile && firstOrderData.order_number) {
            try {
                // 1. Send Order Confirmation SMS
                const orderConfirmationText = `Dear ${firstOrderData.account_name || "Customer"}, We have received your order.%0AOrder no: ${firstOrderData.order_number}%0AItem: ${firstOrderData.subcategory} (${firstOrderData.purity || "22 carats"})%0AEst Wt: ${firstOrderData.total_weight_aw || "N/A"} grams%0AEst Delivery Date: ${firstOrderData.estimated_delivery_date || "N/A"}%0AThank you%0ANew Friends Jewellers`;

                const orderConfirmationUrl = "https://www.smsjust.com/blank/sms/user/urlsms.php";
                const orderConfirmationParams = {
                    username: process.env.SMS_USERNAME || "friendsjewellers",
                    pass: process.env.SMS_PASSWORD || "user@123",
                    senderid: process.env.SMS_SENDERID || "FRNJEW",
                    dest_mobileno: firstOrderData.mobile,
                    message: orderConfirmationText,
                    dltentityid: process.env.SMS_ENTITYID || "1101383680000087435",
                    dlttempid: process.env.SMS_ORDERCONFIRMEDTEMPLATEID || "1107176042640547916",
                    response: "Y",
                };

                const orderConfirmationFinalUrl = `${orderConfirmationUrl}?${Object.entries(orderConfirmationParams)
                    .map(([k, v]) => `${k}=${v}`)
                    .join("&")}`;

                // 2. Send APK Download SMS
                const apkDownloadText = "Dear Customer, Please click on the link below to download the APK to know your order details : https://drive.google.com/file/d/1oVzEOoTlWQnQpZB1-iln3NjbwjXw-Ybn/view?usp=drive_link - NEW FRIENDS JEWELLERY";

                const apkDownloadParams = {
                    username: process.env.SMS_USERNAME || "friendsjewellers",
                    pass: process.env.SMS_PASSWORD || "user@123",
                    senderid: process.env.SMS_SENDERID || "FRNJEW",
                    dest_mobileno: firstOrderData.mobile,
                    message: encodeURIComponent(apkDownloadText),
                    dltentityid: process.env.SMS_ENTITYID || "1101383680000087435",
                    dlttempid: SMS_CONFIG.templateIds.app_download || "1107176139706909553",
                    response: "Y",
                };

                const apkDownloadFinalUrl = `${orderConfirmationUrl}?${Object.entries(apkDownloadParams)
                    .map(([k, v]) => `${k}=${v}`)
                    .join("&")}`;

                // Send both SMS messages
                await Promise.all([
                    axios.get(orderConfirmationFinalUrl),
                    axios.get(apkDownloadFinalUrl)
                ]);
            } catch (smsError) {
                console.error("❌ Failed to send SMS:", smsError.message);
            }
        }

        res.status(201).json({ message: "All orders processed successfully", insertedOrUpdated: orders.length });
    } catch (error) {
        console.error("Error processing order:", error);
        res.status(400).json({ error: "Invalid request format", details: error.message });
    }
};


const getAllOrders = (req, res) => {
    OrderModel.getAllOrders((err, results) => {
        if (err) {
            console.error("Error fetching orders:", err);
            return res.status(500).json({ error: "Database error" });
        }
        res.status(200).json(results);
    });
};

const assignOrder = (req, res) => {
    const { orderId } = req.params;
    const { assigned_status, worker_id, worker_name, work_status } = req.body;

    OrderModel.updateOrderAssignment(orderId, assigned_status, worker_id, worker_name, work_status, (err, result) => {
        if (err) {
            console.error("Error updating order assignment:", err);
            return res.status(500).json({ error: "Database error" });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        res.status(200).json({ message: "Order assignment updated successfully" });
    });
};

const updateStatus = (req, res) => {
    const { orderId } = req.params;
    const { order_status } = req.body;

    OrderModel.updateOrderStatus(orderId, order_status, (err, result) => {
        if (err) {
            console.error("Error updating order status:", err);
            return res.status(500).json({ error: "Database error" });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        res.status(200).json({ message: "Order status updated successfully" });
    });
};

// const cancelOrder = (req, res) => {
//     const { orderId } = req.params;

//     OrderModel.cancelOrder(orderId, (err, result) => {
//         if (err) {
//             console.error("Error canceling order:", err);
//             return res.status(500).json({ error: "Database error" });
//         }
//         if (result.affectedRows === 0) {
//             return res.status(404).json({ error: "Order not found" });
//         }
//         res.status(200).json({ message: "Order canceled successfully" });
//     });
// };

// const updateWorkStatus = (req, res) => {
//     const { orderId } = req.params;
//     const { work_status } = req.body;

//     OrderModel.updateWorkStatus(orderId, work_status, (err, result) => {
//         if (err) {
//             console.error("Error updating work status:", err);
//             return res.status(500).json({ error: "Database error" });
//         }
//         if (result.affectedRows === 0) {
//             return res.status(404).json({ error: "Order not found" });
//         }
//         res.status(200).json({ message: "Work status updated successfully" });
//     });
// };

const updateWorkStatus = async (req, res) => {
    const { orderId } = req.params;
    const { work_status, subcategory, mobile, worker_comment, order_number } = req.body;

    let order_status = null;
    if (work_status === "In Progress" || work_status === "Hold") {
        order_status = "Processing";
    } else if (work_status === "Completed") {
        order_status = "Ready for Delivery";
    }

    try {

        await new Promise((resolve, reject) => {
            OrderModel.updateWorkStatus(orderId, work_status, order_status, worker_comment, (err, result) => {
                if (err) return reject(err);
                if (result.affectedRows === 0) return reject({ notFound: true });
                resolve();
            });
        });


        if (work_status === "Completed") {

            const orderMobile = mobile;
            const orderSubcategory = subcategory;
            const orderNumber = order_number;

            // Validate mobile number format
            if (!/^[6-9]\d{9}$/.test(orderMobile)) {
                console.warn("⚠️ Invalid mobile format, skipping SMS:", orderMobile);
            } else {
                const message = `Dear Customer, Order id: ${orderNumber} Item: ${orderSubcategory} is ready to deliver - FRIENDS JEWELLERS`;

                const smsUrl = `https://www.smsjust.com/blank/sms/user/urlsms.php?username=${encodeURIComponent(process.env.SMS_USERNAME)}&pass=${encodeURIComponent(process.env.SMS_PASSWORD)}&senderid=${process.env.SMS_SENDERID}&dest_mobileno=${orderMobile}&message=${encodeURIComponent(message)}&dltentityid=${process.env.SMS_ENTITYID}&dlttempid=${process.env.SMS_ORDERTEMPLATEID}&response=Y`;

                try {
                    const smsResponse = await axios.get(smsUrl);
                    // console.log("📤 SMS Sent. URL:", smsUrl);
                    // console.log("📨 SMS Gateway Response:", smsResponse.data);

                    if (!smsResponse.data.toLowerCase().includes("success")) {
                        console.warn("⚠️ SMS response didn't confirm success:", smsResponse.data);
                    }
                } catch (smsError) {
                    console.error("❌ SMS sending failed:", smsError.response?.data || smsError.message);
                }
            }
        }

        return res.status(200).json({ message: "Work status updated successfully" });

    } catch (err) {
        if (err.notFound) {
            return res.status(404).json({ error: "Order not found" });
        }
        console.error("Error updating work status:", err);
        return res.status(500).json({ error: "Database error" });
    }
};

const updateAssignedStatus = (req, res) => {
    const { orderId } = req.params;
    const { assigned_status } = req.body;

    OrderModel.updateAssignedStatus(orderId, assigned_status, (err, result) => {
        if (err) {
            console.error("Error updating assigned status:", err);
            return res.status(500).json({ error: "Database error" });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        res.status(200).json({ message: "Assigned status updated successfully" });
    });
};

// const requestCancel = (req, res) => {
//     const { orderId } = req.params;

//     OrderModel.requestCancel(orderId, (err, result) => {
//         if (err) {
//             console.error("Error updating cancel request:", err);
//             return res.status(500).json({ error: "Database error" });
//         }

//         if (result.affectedRows === 0) {
//             return res.status(404).json({ error: "Order not found" });
//         }

//         res.status(200).json({ message: "Order cancellation requested successfully" });
//     });
// };

const requestCancel = (req, res) => {
    const { orderId } = req.params;
    const { customerEmail, category, subcategory, orderNumber } = req.body;

    OrderModel.requestCancel(orderId, (err, result) => {
        if (err) {
            console.error("Error updating cancel request:", err);
            return res.status(500).json({ error: "Database error" });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }

        const mailOptions = {
            from: `"Customer" <${customerEmail}>`,
            to: "manitejavadnala079@gmail.com",
            subject: `Cancellation Request for Order #${orderId}`,
            text: `
A cancellation request has been made for the following order:

- Order ID: ${orderId}
- Order Number: ${orderNumber}
- Category: ${category}
- Subcategory: ${subcategory}
- Requested By: ${customerEmail}

Please review this request in the admin dashboard.
            `.trim()
        };

        transporter.sendMail(mailOptions, (error, info) => {
            if (error) {
                console.error("Failed to send cancellation email to admin:", error);
            } else {
                console.log("Cancellation email sent to admin:", info.response);
            }
        });

        res.status(200).json({ message: "Order cancellation requested successfully" });
    });
};

const handleCancelRequest = (req, res) => {
    const { orderId } = req.params;
    const { action } = req.body; // "Approved" or "Rejected"

    OrderModel.handleCancelRequest(orderId, action, (err, result) => {
        if (err) {
            console.error("Error updating cancel request:", err);
            return res.status(500).json({ error: "Database error" });
        }

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }

        res.status(200).json({ message: `Order cancellation ${action.toLowerCase()} successfully` });
    });
};

const updateApproveStatus = (req, res) => {
    const { id } = req.params;
    const { approve_status } = req.body;

    OrderModel.updateDesignApproveStatus(id, approve_status, (err, result) => {
        if (err) {
            console.error("Error updating approve status:", err);
            return res.status(500).json({ error: "Database error" });
        }

        if (approve_status === "Approved") {
            OrderModel.fetchOrderAndDesign(id, (fetchErr, orders) => {
                if (fetchErr) {
                    console.error("Error fetching order details:", fetchErr);
                    return res.status(500).json({ error: "Database error while fetching order details" });
                }

                if (orders.length === 0) {
                    return res.status(404).json({ error: "Order not found" });
                }

                const order = orders[0]; // Get the fetched order details

                OrderModel.updateStatus(order.id, (orderErr) => {
                    if (orderErr) {
                        console.error("Error updating order status:", orderErr);
                        return res.status(500).json({ error: "Database error while updating order status" });
                    }

                    OrderModel.insertNewOrder(order, (insertErr) => {
                        if (insertErr) {
                            console.error("Error inserting new order:", insertErr);
                            return res.status(500).json({ error: "Database error while inserting new order" });
                        }

                        res.status(200).json({ message: "Approve status updated, Order status modified, and new Actual Order created" });
                    });
                });
            });
        } else {
            res.status(200).json({ message: "Approve status updated successfully" });
        }
    });
};

const deleteOrder = (req, res) => {
    const orderId = req.params.id;

    OrderModel.deleteOrderById(orderId, (err, result) => {
        if (err) {
            console.error("Error deleting order:", err);
            return res.status(500).json({ error: "Database error" });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        res.status(200).json({ message: "Order deleted successfully!" });
    });
};

const getOrderController = async (req, res) => {
    try {
        const { id } = req.params;
        const order = await OrderModel.getOrderById(id);  // ✅ Use OrderModel.getOrderById

        if (!order) {
            return res.status(404).json({ error: "Order not found" });
        }

        res.status(200).json(order);
    } catch (error) {
        console.error("Error fetching order:", error);
        res.status(500).json({ error: "Database error" });
    }
};

const updateOrderController = async (req, res) => {
    try {
        const { id } = req.params;
        let updatedOrder = { ...req.body };

        // Remove imagePreview since it's not stored in the database
        delete updatedOrder.imagePreview;

        let imageUrl = null;
        let imageFile = req.files?.image;

        // Handle Base64 Image Conversion
        if (req.body.imagePreview && req.body.imagePreview.startsWith("data:image")) {
            const base64Data = req.body.imagePreview.replace(/^data:image\/\w+;base64,/, "");
            const imageBuffer = Buffer.from(base64Data, "base64");
            const imageName = `uploads/${Date.now()}.png`;

            fs.writeFileSync(imageName, imageBuffer); // Save file
            imageUrl = `/${imageName}`; // Store path for DB
        }
        // If file is uploaded via FormData
        else if (imageFile) {
            imageUrl = `/uploads/${imageFile.filename}`;
        }

        // If an image was processed, update its URL in the database
        if (imageUrl) {
            updatedOrder.image_url = imageUrl;
        }

        // Update the order in the database
        const result = await OrderModel.updateOrder(id, updatedOrder);

        // Check if update was successful
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found or no changes made" });
        }

        res.status(200).json({ message: "Order updated successfully", imageUrl });
    } catch (error) {
        console.error("Error updating order:", error);
        res.status(500).json({ error: "Failed to update order" });
    }
};

// const updateInvoiceStatus = async (req, res) => {
//     const { orderIds, invoiceNumber } = req.body;

//     if (!orderIds || orderIds.length === 0 || !invoiceNumber) {
//         return res.status(400).json({ message: "Invalid request data" });
//     }

//     try {
//         await OrderModel.updateInvoiceStatus(orderIds, invoiceNumber);
//         res.json({ message: "Invoice status updated successfully" });
//     } catch (error) {
//         console.error("Error updating invoice status:", error);
//         res.status(500).json({ message: "Failed to update invoice status" });
//     }
// };

const updateInvoiceStatus = async (req, res) => {
    const { orderNumbers, invoiceNumber } = req.body;

    if (!orderNumbers || orderNumbers.length === 0 || !invoiceNumber) {
        return res.status(400).json({ message: "Invalid request data" });
    }

    try {
        // Update invoice status and order status to Delivered
        await OrderModel.updateInvoiceStatus(orderNumbers, invoiceNumber);

        // Also update order_status to 'Delivered'
        await OrderModel.updateOrderStatusToDelivered(orderNumbers);

        res.json({ message: "Invoice and order status updated successfully" });
    } catch (error) {
        console.error("Error updating invoice and order status:", error);
        res.status(500).json({ message: "Failed to update invoice and order status" });
    }
};

const getLatestInvoiceNumber = async (req, res) => {
    try {
        const latestInvoice = await OrderModel.getLatestInvoiceNumber();
        res.json({ latestInvoiceNumber: latestInvoice });
    } catch (error) {
        console.error("Error fetching latest invoice number:", error);
        res.status(500).json({ message: "Failed to fetch latest invoice number" });
    }
};

const updateEstimateStatus = async (req, res) => {
    const { orderNumbers, estimateNumber } = req.body;

    if (!orderNumbers || orderNumbers.length === 0 || !estimateNumber) {
        return res.status(400).json({ message: "Invalid request data" });
    }

    try {
        await OrderModel.updateEstimateStatus(orderNumbers, estimateNumber); // ✅ orderNumbers
        res.json({ message: "Estimate status updated successfully" });
    } catch (error) {
        console.error("Error updating estimate status:", error);
        res.status(500).json({ message: "Failed to update estimate status" });
    }
};

const getLatestEstimateNumber = async (req, res) => {
    try {
        const latestEstimate = await OrderModel.getLatestEstimateNumber();
        res.json({ latestEstimateNumber: latestEstimate });
    } catch (error) {
        console.error("Error fetching latest Estimate number:", error);
        res.status(500).json({ message: "Failed to fetch latest Estimate number" });
    }
};

const deleteOrderByOrderNumber = (req, res) => {
    const orderNumber = req.params.orderNumber;

    OrderModel.deleteOrderByOrderNumber(orderNumber, (err, result) => {
        if (err) {
            console.error("Error deleting order by order_number:", err);
            return res.status(500).json({ error: "Database error" });
        }
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        res.status(200).json({ message: "Order deleted successfully by order_number!" });
    });
};





module.exports = {
    getLastOrderNumber,
    createOrder,
    getAllOrders,
    assignOrder,
    updateStatus,
    // cancelOrder,
    updateWorkStatus,
    updateAssignedStatus,
    requestCancel,
    handleCancelRequest,
    updateApproveStatus,
    deleteOrder,
    getOrderController,
    updateOrderController,
    updateInvoiceStatus,
    getLatestInvoiceNumber,
    updateEstimateStatus,
    getLatestEstimateNumber,
    deleteOrderByOrderNumber
};
