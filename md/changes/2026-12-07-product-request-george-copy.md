# Product-request copy recipient

The owner requested that product requests also go to george@proto.co.za. The shared product-request email handler now copies George, preserving the configured primary recipient (online@proto.co.za by default), the customer reply-to, and the reference image. It omits CC when George is already the primary recipient to avoid a duplicate destination.

Verification: actual-handler tests check the primary and CC recipients, duplicate handling, long filenames, extensionless images, approval checks and invalid image rejection with all external transport mocked. No stock, baskets, product settings, database or order-email routing change.
